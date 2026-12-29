# Carwash app

A phone web app for running the carwash: staff log each car with photos, customers get text messages,
payments are tied to each car, washers' commission is worked out automatically, stock use is checked
against the cars washed, and the owner gets an alert for every car plus an evening summary.

- `web/` is the app that runs on phones (React, built with Vite).
- `supabase/migrations/` is the database, its security rules and all the business rules.
- `supabase/functions/` holds four small server functions: sending texts, receiving M-Pesa payments, adding staff, and reading contracts.

See **SETUP.md** for how to put it online, step by step.

## Who can do what

| | Washer | Cashier | Supervisor | Owner |
|---|---|---|---|---|
| Log a car, mark it ready | ✓ | ✓ | ✓ | ✓ |
| Take payment, cancel a car | ✓ | ✓ | ✓ | ✓ |
| Cash-up, stock count | | ✓ | ✓ | ✓ |
| See today's figures, alerts, record deliveries | | | ✓ | ✓ |
| Prices, discounts, commission rate, staff, settings, contracts | | | | ✓ |

## Safeguards against fraud

- Each person has their own login; every change is recorded against a name in an audit log.
- Staff phones can read records but cannot edit or delete them. Every change goes through checked database functions.
- Cars, payments, commission payouts, cash-ups and stock movements can't be deleted; a car can only be cancelled, with a reason, and the owner is told.
- Prices come only from the owner's price list. Discounts wait for the owner's approval.
- Arrival and finished photos are required, date-stamped, and can't be replaced or deleted from a phone.
- Each M-Pesa code can be used once. With M-Pesa linked, only payments that actually reached the till are accepted.
- Customers get a text receipt with the amount paid.
- The daily cash-up is compared with the cash payments recorded; gaps go to the owner.
- Stock use is worked out from the cars washed and compared with weekly counts; gaps go to the owner.
- Warnings for cars logged outside working hours, two cancellations by one person in a day, and mostly-cash payments by one person.

## Contract reader

Under **More → Contracts**, the owner adds a contract as a PDF or photos of its pages. Claude reads it and lists
loopholes and risks, each with the clause, the exact words and what to ask for. It also finds the end date and the
notice period. The owner gets an alert and a text 90, 60, 30, 14, 7 and 1 days before the contract ends and before
the last day to give notice, and on the day itself.

Claude's reading can be wrong, so the app asks the owner to check the dates. It is not legal advice.

- `supabase/functions/read-contract/review.ts` holds the instructions given to Claude and the shape of its answer.
- `supabase/migrations/20261229000000_contracts.sql` holds the records, the privacy rules and the daily reminder job.

## Working on the code

```
cd web
cp .env.example .env    # then fill in the two Supabase values
npm install
npm run dev
```
