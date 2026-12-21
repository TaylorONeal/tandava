# Synthetic Studio Example

Every name, number, and event in this file is invented for documentation. It does not describe any real studio, person, customer, or account.

## Synthetic profile

- Studio reference: `studio_example_001`
- Display name: Example Movement Studio
- Currency: USD
- Time zone for examples: UTC

## Synthetic month

| Measure | Synthetic value |
| --- | ---: |
| Classes scheduled | 48 |
| Bookings | 512 |
| Cancellations | 37 |
| Gross sales in cents | 384000 |
| Refunds in cents | -12000 |
| Loyalty points earned | 10240 |
| Loyalty points redeemed | 6100 |

## Worked checks

- Booking rate check: 512 bookings across 48 classes is about 10.7 bookings per class.
- Net synthetic sales before fees and tax: 384000 minus 12000 equals 372000 cents.
- Loyalty check: earned minus redeemed equals 4140 points before expiry or adjustments.

## How to use this example

Use it to test report layouts, ledger reconciliation, and payout arithmetic. Replace every value with your own data in a private environment. Do not paste real customer exports into public issues, tests, or documentation.

## Security review checklist

- [ ] Fixtures use invented names and opaque references only.
- [ ] No real emails, phone numbers, payment details, or addresses appear in fixtures.
- [ ] Screenshots for docs use synthetic accounts.
- [ ] Test databases are separate from production data.
