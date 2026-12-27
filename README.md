# Shortfall

**[Open Shortfall](https://shortfall-export.vercel.app/)** · [Try the live sample](https://shortfall-export.vercel.app/review.html) · [Create an account](https://shortfall-export.vercel.app/access.html?mode=signup)

A small textile exporter invoices $10,000 and receives $9,770. How much should they ask the buyer about? Shortfall checks each deduction against the payment terms and brings the exporter, accountant and buyer together to review the evidence.

## Try it in a minute

1. Open the [sample review](https://shortfall-export.vercel.app/review.html). The seller covers a $30 bank charge. The $200 discount applies if the payment **arrives** by 10 March. It arrived on 12 March.
2. Select **Sent by**. The buyer sent the payment on 9 March, so both deductions now qualify.
3. Uncheck **Include transfer confirmation**. Shortfall asks for evidence before suggesting a payment claim.
4. Restore the original terms to save the case. Explore the sources, draft a follow-up or download a report without signing in.

The example documents are fictional. Download the [invoice](public/examples/invoice.pdf), [bank credit advice](public/examples/bank.pdf) and [buyer confirmation](public/examples/buyer.pdf) to try the file reader.

## Work together

| Role | Workflow |
| --- | --- |
| Exporter | Create and save a review, invite a reviewer or buyer, check a reply and resolve or reopen the case. |
| Accountant | Start an independent review or join an assigned case, check documents, ask the buyer for evidence and record the decision. |
| Buyer | Accept a private invitation, inspect the payment details and respond with a transfer date and supporting text. |

To test collaboration, create separate accounts in different browser profiles. From the case activity page, make a private invitation and open it using the intended role. Invitations expire after seven days, work once and should only be shared with the intended recipient. Users choose their own names. Shortfall does not verify identity or email ownership. A buyer sees shared payment fields and requests, without access to the review team's source documents or private notes.

## How it works

- The browser reads single-invoice USD records in labelled English text, TXT or selectable PDF. The PDF limit is 10 pages and 5 MB. Scans and password-protected files are unsupported.
- A local classifier trained on 38 synthetic examples suggests whether a clause refers to the transfer or receipt date. The reviewer checks all fields. Integer-cent arithmetic checks the agreed fee allocation and a single claimed discount against its deadline. Unresolved deductions remain separate.
- A guest review stays in the browser. Saving sends structured fields and extracted text to a private workspace. Buyer replies change the review only after a reviewer confirms the evidence. No automatic emails, bank access or ledger writes.
- Account access uses a username and password, salted scrypt password hashes and HTTP-only session cookies. There is no password reset. Case access and versions are checked on the server. Workspace capacity is 3 MB per account, up to 100 owned cases. The owner can delete a case and a user can delete their account after removing their owned cases.
- This is a working MVP. Use sample or redacted data during evaluation. It has not been validated on production banking records.

## Run locally

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
npm test
```

Open http://127.0.0.1:3000. Run tests in a separate terminal. The development server stores test accounts under the ignored `node_modules/.shortfall-local` directory. Tests use isolated temporary storage. No production credentials are required.

## Deploy

Use a Vercel project linked to this repository with static output in `public/` and a Node function at `api/service.js`. Connect a **private** Vercel Blob store to provision `BLOB_READ_WRITE_TOKEN` in the hosting environment. The hosted service has no fallback to local files. Never commit credentials.

Mozilla PDF.js, DM Sans and Newsreader ship with their licence files in `public/`.
