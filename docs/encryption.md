# Encrypting documents

By default the terms and deliveries are stored as plain text by the document service. It only shows them to the escrow's parties, but it **can read them**. For anything sensitive, tick **Encrypt the terms and deliveries end to end** when you create an escrow. It is optional and per escrow.

## What happens

1. Your browser makes a random 256-bit **document key** for the escrow.
2. It encrypts the terms with AES-256-GCM and records the SHA-256 of the **encrypted text** on-chain, the same way it would for plain text.
3. The document service stores the encrypted text. It checks the fingerprint exactly as before, and never sees the content or the key.
4. The key stays in your browser. The escrow page shows a link that carries it in the `#fragment` (`/escrows/12#k=…`). Browsers never send the fragment to a server. You send that link to the freelancer and to any arbiter or approver. Opening it saves the key in their browser and removes it from the address bar.
5. When the freelancer delivers, their browser sees the terms are encrypted and encrypts the delivery with the same key before it is fingerprinted and stored.
6. Anyone holding the key opens each document, and the page still checks its fingerprint against the chain, so the service cannot swap one for another.

The contract is unchanged. It only ever stores 32-byte hashes.

## What it protects, and what it does not

| Protects | Does not protect |
|---|---|
| The terms and deliveries from the document service, its database, its backups and its operators | The fact that an escrow exists, who is in it, the amounts and the milestone titles. All of that is on-chain and public |
| Against the service swapping or editing a document. GCM authenticates the text, and the fingerprint is checked in your browser | Against anyone you give the key to. They can read every document in the escrow, past and future |
| Terms from being passed off as a delivery, or the reverse (the kind is part of what is authenticated) | The delivery link's destination. If the delivery is a link, whoever hosts the work still sees who opens it |

## Things to know

- **A lost key cannot be recovered.** There is no reset, because nobody else has it. Keep the link in a password manager. A browser that clears its storage loses the key.
- **Download the encrypted copy** from the terms panel as a backup of the text. It is useless without the key.
- **Pasting the original plain text into "Verify documents" will not match.** The fingerprint is of the encrypted text. The check shown beside each document does the right thing automatically.
- **It is chosen when the escrow is created.** An existing escrow cannot be switched over, because its fingerprints are already of plain text.
- **Size.** The service's limits apply to the encrypted text, which is about a third longer, so there is a little less room for terms and deliveries (the form says so).
- **Whoever can open the page with the key can read it.** Sharing the link in a channel others can read shares the key too.

## For developers

The SDK exposes the same pieces the web app uses: `generateDocumentKey`, `encryptDocument(key, "terms" | "delivery", text)`, `decryptDocument`, `isEncrypted` and the size helpers `encryptedSize` and `maxPlaintextBytes`. An encrypted document is the text `trvenc1.<nonce>.<ciphertext>` (URL-safe base64). Pass it to `createEscrow` as `terms`, or to `submitMilestone` as the delivery, and upload it with `docs.uploadTerms` and `docs.uploadDelivery` as usual.
