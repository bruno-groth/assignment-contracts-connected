# Demo script

A walkthrough in about 3 minutes: from three old contracts to the finished Bayside Concrete contract. It also shows two mistakes the app catches.

## Before you start

1. Add an API key to `.env`, as explained in the [README](../README.md#api-keys-optional). Without a key the app still works, but you copy all 17 values yourself.
2. Start the app with `docker compose up --build`.
3. Start from zero: the first screen must say "Set up your template". If it says "New contract", run `docker compose down`, delete the `data/` folder and start the app again.
4. Copy the three Word files from `.claude/context/challenge/docs/` to a folder that is easy to find, because `.claude` is hidden in most file managers.
5. Open <http://localhost:5173>, and keep the values in step 2 below ready to paste.

## 1. Set up the template (about 1 minute)

| Do | Say |
|---|---|
| Drop the three Word files on the page | "Renee starts with contracts she has already sent. She does this once." |
| Wait for the list, usually 12 to 25 seconds | "AI reads the first contract and only suggests which parts change. It never writes contract text." |
| Scroll through the list and open "In 4 places" under Subcontractor Name | "Each value is shown in its sentence, so Renee can check it. The app also compares the three contracts." |
| Point at Retainage | "Last year an old retainage stayed in a copied contract. Here it is a blank, so that cannot happen unnoticed." |
| Click **These are right, save my template** | "Before saving, code checks that the template gives back each old contract, word for word." |
| Show the template, then click **Start my first contract** | "This is the template. The words in brackets are the blanks, and no old name or amount is left." |

## 2. Fill in the Bayside contract (about 1 minute)

Pick **Lakewood Elementary School Addition**. Say: "A known project brings its number, address and owner."

Then type or paste:

| Field | Value |
|---|---|
| Subcontractor Name | Bayside Concrete Co. |
| Subcontractor Address | 5100 Gandy Blvd, Tampa, FL 33611 |
| Subcontractor License Number | CGC1533310 |
| Subcontractor Signer Name | Luis Ferreira |
| Subcontractor Signer Title | Owner |
| Scope Name | Concrete Work |
| Scope Description | Concrete foundations and slab on grade. |
| Contract Amount | 638,000 |
| Start Date | 7/13/2026 |
| Completion Date | 11/20/2026 |
| Effective Date | **Leave it empty for now** |

Finish with two deliberate steps:

1. For retainage, pick **ten percent (10%)**. This is the mistake Marcus described.
2. Click **Use NB-2026-047-SC-006**, then **Check the contract**.

## 3. Check, correct and download (about 1 minute)

| Do | Say |
|---|---|
| Point at the retainage warning | "This project used 5% before, so the app warns before anything goes out." |
| Point at "Not ready to download yet" | "A value is missing, so the contract cannot be downloaded." |
| Click **Effective Date** in the list of missing values and type `6/22/2026` | "It brings her straight to the empty field." |
| Pick **five percent (5%)**, then click **Check the contract** | "Now the rate matches the earlier contract for this project." |
| Point at "Wording unchanged" | "Code checked all 51 paragraphs. Only the blanks are different, which is what Priya needs." |
| Click **Download the Word file** and open it | "A normal Word file, ready for Renee to send from Outlook." |

In Word, show the amount written in words (2.1), the retainage (4.1), the signature block and the footer.

## Good to know

- Retainage, the subcontract number, the effective date and the title line "Concrete Work" are our choices, because the brief does not give them. [PRODUCT.md](../PRODUCT.md) explains why.
- If the AI does not answer, the list opens empty after up to a minute. Click **Use other contracts** to drop the files again, or copy the values by hand.
- Do not reload the page while filling in the form: what you typed is lost.
- To run the demo again, repeat step 3 of "Before you start". Otherwise the app opens on "New contract" and suggests number SC-007.
