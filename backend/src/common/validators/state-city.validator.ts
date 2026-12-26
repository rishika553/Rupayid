import { registerDecorator, type ValidationArguments, type ValidationOptions } from 'class-validator';
import { INDIA_STATE_NAMES, isValidStateCity } from '../india-locations';

/** State must be one of the 28 states / 8 Union Territories. */
export function IsIndianState(options?: ValidationOptions) {
  return (object: object, propertyName: string) =>
    registerDecorator({
      name: 'isIndianState',
      target: object.constructor,
      propertyName,
      options: { message: 'Choose a state or Union Territory from the list', ...options },
      validator: {
        validate: (value: unknown) => value == null || (typeof value === 'string' && INDIA_STATE_NAMES.includes(value)),
      },
    });
}

/** City must belong to the state sent in the same request (or to any state when state is omitted). */
export function IsCityOfState(stateField = 'state', options?: ValidationOptions) {
  return (object: object, propertyName: string) =>
    registerDecorator({
      name: 'isCityOfState',
      target: object.constructor,
      propertyName,
      options: { message: 'Choose a city from the list for the selected state', ...options },
      validator: {
        validate: (value: unknown, args: ValidationArguments) => {
          if (value == null) return true;
          if (typeof value !== 'string') return false;
          const state = (args.object as Record<string, unknown>)[stateField];
          return isValidStateCity(typeof state === 'string' ? state : null, value);
        },
      },
    });
}
