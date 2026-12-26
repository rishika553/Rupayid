import { ValidationPipe } from '@nestjs/common';
import { UpdateCustomerProfileDto } from '../../modules/customers/dto/update-customer-profile.dto';
import { INDIA_REGIONS } from '../india-locations';

const pipe = new ValidationPipe({ whitelist: true, transform: true });
const parse = (body: unknown) => pipe.transform(body, { type: 'body', metatype: UpdateCustomerProfileDto });

describe('state and city validation', () => {
  it('lists all 28 states and 8 Union Territories', () => {
    expect(INDIA_REGIONS.filter((r) => r.type === 'State')).toHaveLength(28);
    expect(INDIA_REGIONS.filter((r) => r.type === 'Union Territory')).toHaveLength(8);
    expect(INDIA_REGIONS.every((r) => r.cities.length > 0)).toBe(true);
  });
  it('accepts a city that belongs to the chosen state', async () => {
    await expect(parse({ state: 'Karnataka', city: 'Mysuru' })).resolves.toMatchObject({ state: 'Karnataka', city: 'Mysuru' });
    await expect(parse({ state: 'Delhi', city: 'New Delhi' })).resolves.toBeDefined();
  });
  it('rejects unknown states and cities from another state', async () => {
    await expect(parse({ state: 'Atlantis', city: 'Mysuru' })).rejects.toThrow();
    await expect(parse({ state: 'Kerala', city: 'Mysuru' })).rejects.toThrow();
  });
});
