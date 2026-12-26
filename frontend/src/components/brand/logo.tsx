import Image from 'next/image';
import Link from 'next/link';
import { cn } from '@rupayaid/ui';

export function Logo({
  href = '/dashboard',
  compact = false,
  className,
}: {
  href?: string;
  compact?: boolean;
  className?: string;
}) {
  return (
    <Link
      href={href}
      aria-label="RupayAid dashboard"
      className={cn('flex shrink-0 items-center', className)}
    >
      {compact ? (
        <Image src="/brand/logo-icon.png" alt="RupayAid" width={36} height={36} className="size-9" priority />
      ) : (
        <Image
          src="/brand/logo-horizontal.png"
          alt="RupayAid"
          width={801}
          height={230}
          className="h-9 w-auto"
          priority
        />
      )}
    </Link>
  );
}
