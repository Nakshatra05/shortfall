# Shortfall

**[Open the working app on Vercel](https://shortfall-export.vercel.app/)** · No sign-in or bank connection required

Shortfall helps a small exporter investigate a short payment on a single US dollar invoice. The app separates bank fees, claimed early payment discounts and unexplained amounts, so a reviewer can decide what evidence to request.

## Try the sample

[Invoice](public/examples/invoice.pdf) · [Bank credit advice](public/examples/bank.pdf) · [Buyer confirmation](public/examples/buyer.pdf)

A fictional exporter invoices $10,000. The buyer claims a $200 discount and the bank deducts a $30 fee. The bank credits $9,770 on 12 March. Change the terms from “received by 10 March” to “sent by 10 March”. The buyer sent the transfer on 9 March. Removing that evidence leaves the discount unresolved.

## Run locally

Serve the static directory with `python -m http.server 8000 --directory public`, then open http://localhost:8000. Run the unit tests with `node --test tests/*.test.js` on Node 24. No package installation or API keys are needed.

## Design and limits

- Browser-local PDF and TXT intake for labelled English documents. Text-based PDF only, up to 10 pages and 5 MB. No OCR.
- Label-based extraction plus a small statistical text classifier trained on synthetic clauses. Its suggestion is advisory. Verify dates, fees, clauses and amounts against original records.
- Deterministic integer-cent arithmetic. Only the agreed, claimed discount rate on the full invoice is supported. This is a reconciliation aid, not a guarantee of payment or a legal determination.
- No bank connection, ledger edits, automatic emails or remote model calls. No real customer records are included.
- Mozilla PDF.js and DM Sans are bundled with their respective licences in public/.
