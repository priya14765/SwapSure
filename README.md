# SwapSure

A mobile-friendly web app that helps small medical shops return medicines to suppliers before the return deadline.

## What it does
- Add, edit and delete suppliers and medicine batches
- Sorts batches by return deadline (expiry date minus the supplier's return window)
- Statuses: Urgent (0-15 days left), Plan return (16-60), Monitor (over 60), Return window missed, Expired
- Groups returnable stock by supplier, exports CSV and copies a message to send
- Optional: reads an invoice photo, with a confirmation screen before saving
- Dashboard with totals, next deadlines and charts; search and status filter
- Mark stock as returned, with history and undo
- CSV import, JSON backup and restore, and a test date for validation

"Value at risk" means Urgent plus Plan return stock. A batch counts as expired from the day after its expiry date.
A duplicate means the same medicine name and batch number for the same supplier.

## Run it
Open `index.html` in a browser. No login or server is needed.

### Invoice photo (optional)
Needs Node 18+ and an Anthropic API key (paid, per use).

    # macOS / Linux
    ANTHROPIC_API_KEY=your_key node server.js

    # Windows PowerShell
    $env:ANTHROPIC_API_KEY="your_key"; node server.js

Then open http://localhost:3000. Never commit the key.

Data saved when opening `index.html` directly is separate from data saved at localhost or the public link.

## Publish
1. Create an empty public repository named `swapsure` on GitHub.
2. In this folder run:

       git init
       git add .
       git commit -m "SwapSure"
       git branch -M main
       git remote add origin https://github.com/YOUR_USERNAME/swapsure.git
       git push -u origin main

3. On GitHub: Settings > Pages > Deploy from a branch > `main` / `(root)` > Save.
4. The link will be https://YOUR_USERNAME.github.io/swapsure/

GitHub Pages cannot run `server.js`, so invoice photo does not work on the public link. Manual entry does.

## Limitations
- Data stays in one browser. Clearing browser data deletes it. There is no sync or backup.
- No reminders or notifications.
- Supplier return rules are reduced to a single number of days.
- Invoice reading can be wrong. Check every value. The server is for local use only.

## AI tools used
- Claude (Anthropic): wrote the source code from the team's prompts
- Claude API: optional invoice photo reading
- Add any other tools your team used
