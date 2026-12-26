import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { UserService } from '../user/user.service';
import { ReferralsService } from '../referrals/referrals.service';
import { SessionService } from './session.service';
import { NotificationsService } from '../notifications/notifications.service';
import { verifyGoogleIdToken, type GoogleIdentity } from './google-id-token';
import { sha256 } from './crypto.util';
import { parseCorsOrigins } from '../../common/config/app.config';
import type { GoogleAuthDto, RegisterDto } from './dto/auth.dto';
import { PrismaService } from '../prisma/prisma.service';

function isUniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly userService: UserService,
    private readonly referrals: ReferralsService,
    private readonly sessions: SessionService,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  private async notifyNewCustomer(userId: string, via: string) {
    await this.notifications.notifyStaff({
      event: 'NEW_CUSTOMER',
      title: 'New customer registered',
      body: `A new customer signed up with ${via}.`,
      link: '/admin/dashboard',
      referenceId: userId,
      dedupeKey: `new-customer:${userId}`,
    });
  }

  async loginWithPassword(email: string, password: string, ip: string, userAgent?: string) {
    const user = await this.userService.findByEmail(email.trim().toLowerCase());
    if (!user?.passwordHash) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    return this.sessions.issueCustomerSession(user.id, ip, userAgent);
  }

  async register(dto: RegisterDto, ip: string, userAgent?: string) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.userService.findByEmail(email);
    if (existing) {
      throw new ConflictException('An account with this email already exists. Sign in instead.');
    }

    await this.referrals.assertUsableCode(dto.referralCode);

    const hashedPassword = await bcrypt.hash(dto.password, 12);
    const user = await this.userService
      .create({
        email,
        passwordHash: hashedPassword,
        firstName: dto.firstName.trim(),
        lastName: dto.lastName?.trim() ?? '',
      })
      .catch((error: unknown) => {
        if (isUniqueViolation(error)) {
          throw new ConflictException('An account with this email already exists. Sign in instead.');
        }
        throw error;
      });

    await this.referrals.provisionForUser(user.id, ip, userAgent);
    await this.referrals.applyAtFirstVerification({
      refereeId: user.id,
      rawCode: dto.referralCode,
      firstVerification: true,
      ip,
      userAgent,
    });
    await this.notifyNewCustomer(user.id, 'email');

    return this.sessions.issueCustomerSession(user.id, ip, userAgent);
  }

  /** Lets the app show a prefilled registration form before anything is created. */
  async previewGoogle(idToken: string) {
    const identity = await this.googleIdentity(idToken);
    const user = await this.findGoogleUser(identity);
    return {
      exists: Boolean(user),
      email: identity.email,
      firstName: identity.firstName,
      lastName: identity.lastName,
    };
  }

  private async googleIdentity(idToken: string) {
    const clientId = (
      this.config.get<string>('GOOGLE_CLIENT_ID') ||
      this.config.get<string>('jwt.googleClientId') ||
      process.env.GOOGLE_CLIENT_ID ||
      ''
    ).trim();
    if (!clientId) {
      throw new ServiceUnavailableException('Google sign-in is not configured');
    }

    return verifyGoogleIdToken(idToken, clientId);
  }

  private async findGoogleUser(identity: GoogleIdentity) {
    const linked = await this.prisma.user.findUnique({ where: { googleId: identity.googleId } });
    if (linked) return linked;
    const byEmail = await this.prisma.user.findUnique({ where: { email: identity.email } });
    if (byEmail?.googleId) {
      throw new ConflictException('This email is already linked to a different Google account.');
    }
    return byEmail;
  }

  async loginWithGoogle(dto: GoogleAuthDto, ip: string, userAgent?: string) {
    const identity = await this.googleIdentity(dto.idToken);
    let user = await this.findGoogleUser(identity);

    if (!user) {
      await this.referrals.assertUsableCode(dto.referralCode);
      const passwordHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12);
      user = await this.prisma.user
        .create({
          data: {
            email: identity.email,
            emailVerified: true,
            googleId: identity.googleId,
            passwordHash,
            firstName: dto.firstName?.trim() || identity.firstName,
            lastName: dto.lastName?.trim() ?? identity.lastName,
            status: 'ACTIVE',
          },
        })
        .catch(async (error: unknown) => {
          // A double tap can race two first sign-ins; the second one just signs in.
          const existing = isUniqueViolation(error) ? await this.findGoogleUser(identity) : null;
          if (!existing) throw error;
          return existing;
        });
      await this.referrals.provisionForUser(user.id, ip, userAgent);
      await this.referrals.applyAtFirstVerification({
        refereeId: user.id,
        rawCode: dto.referralCode,
        firstVerification: true,
        ip,
        userAgent,
      });
      await this.notifyNewCustomer(user.id, 'Google');
    } else if (!user.googleId) {
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: {
          googleId: identity.googleId,
          emailVerified: true,
        },
      });
    }

    return this.sessions.issueCustomerSession(user.id, ip, userAgent);
  }

  async getProfile(userId: string) {
    return this.userService.findById(userId);
  }

  async requestPasswordReset(email: string) {
    const user = await this.userService.findByEmail(email.trim().toLowerCase());
    if (user?.passwordHash) {
      await this.prisma.otpRequest.updateMany({
        where: { userId: user.id, purpose: 'PASSWORD_RESET', status: 'ACTIVE' },
        data: { status: 'CANCELLED' },
      });
      const token = crypto.randomBytes(32).toString('hex');
      await this.prisma.otpRequest.create({
        data: {
          userId: user.id,
          otpHash: sha256(token),
          purpose: 'PASSWORD_RESET',
          channel: 'EMAIL',
          target: user.email,
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
          maxAttempts: 5,
        },
      });
      const appUrl = parseCorsOrigins(process.env.CORS_ORIGIN)[0];
      const resetUrl = `${appUrl}/reset-password?token=${token}`;
      await this.notifications.publish({
        eventType: 'PASSWORD_RESET',
        userId: user.id,
        destination: user.email,
        variables: { resetUrl },
      });
      if (process.env.NODE_ENV !== 'production') {
        this.logger.log(`Password reset link for ${user.email}: ${resetUrl}`);
      }
    }
    return { message: 'If that email is registered, we sent a reset link.' };
  }

  async resetPassword(token: string, password: string) {
    const hashed = sha256(token.trim());
    const request = await this.prisma.otpRequest.findFirst({
      where: { otpHash: hashed, purpose: 'PASSWORD_RESET', status: 'ACTIVE' },
    });
    if (!request || request.expiresAt < new Date()) {
      if (request) {
        await this.prisma.otpRequest.update({
          where: { id: request.id },
          data: { status: 'EXPIRED' },
        });
      }
      throw new BadRequestException('This reset link is invalid or has expired.');
    }
    if (request.attempts >= request.maxAttempts) {
      await this.prisma.otpRequest.update({
        where: { id: request.id },
        data: { status: 'CANCELLED' },
      });
      throw new BadRequestException('This reset link is no longer valid.');
    }
    const passwordHash = await bcrypt.hash(password, 12);
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: request.userId },
        data: { passwordHash },
      }),
      this.prisma.otpRequest.update({
        where: { id: request.id },
        data: { status: 'USED', consumedAt: new Date(), attempts: { increment: 1 } },
      }),
      this.prisma.session.deleteMany({ where: { userId: request.userId } }),
    ]);
    return { message: 'Password updated. Sign in with your new password.' };
  }
}
