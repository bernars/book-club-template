# Contributing

Thanks for your interest in the app. This is a personal project, so there's no promise that a change will be reviewed or added. Before you start on something big, open an issue to talk about it.

To run the app on your computer, follow "For developers" in the [README](README.md).

## Making a change

1. Create a branch.
2. Make your change. If you're fixing a bug, add a test that fails without your fix.
3. Run the same checks that GitHub will run:

   ```bash
   npm test
   npx tsc --noEmit
   npm run lint
   ```

4. Open a pull request and fill in the form. It asks what changed, how to test it, and what you've checked.

## Reporting a security problem

If you find a way to see or change something you shouldn't be able to, don't open a public issue. [Report it privately](https://github.com/bernars/book-club-template/security/advisories/new) instead.

## Testing your change

The automated tests use made-up answers in place of Supabase and Resend, so they can pass even if something doesn't work with the real services. Try your change in the app too, using your test project.

- **Test what people see and what the server allows:** Hiding a button doesn't stop someone from sending the request another way, so test the API route too.
- **Add new API routes to the sign-in tests:** Add routes for members to `app/api/member-gate.test.ts`, and routes for admins to `app/api/admin-gate.test.ts`. These tests check that a route turns away people who shouldn't use it.
- **Try it as different people:** Check your change signed out, as a member, and as an admin.

## Finding your way around

- **`app/`:** The pages, and the API routes in `app/api/`.
- **`components/`:** The parts that pages are built from.
- **`lib/data-server.ts`:** Reads and writes data on the server.
- **`lib/data.ts`:** Reads and writes data from the browser.
- **`lib/email-templates.ts`:** The wording of the club's emails.
- **`lib/rcv.ts`:** Counts the ranked-choice votes.
- **`supabase/`:** The database's tables, security rules and updates.

## Keeping members' information safe

- **Protect every table:** Turn on row level security for each new table. Without it, anyone can read and change what's in the table.
- **Check who's asking:** In API routes, use `requireMember()` or `requireAdmin()` from `lib/route-auth.ts`. Never trust a member ID sent in a request.
- **Share only what's needed:** Visitors can see many pages without signing in, so never send a member's email address or private notes to a page.
- **Report failed saves:** Functions that save something should return an error if it fails, and the page should tell the person.
- **Keep private things out of the code:** Never commit keys, passwords, or anyone's real name or email address. Use made-up people in tests.

## Changing the database

1. Add a file to `supabase/migrations/`, numbered after the last one. Make it safe to run more than once.
2. End the file by recording its number, the way the existing files do.
3. Make the same change in `supabase/schema.sql`, which new clubs start from.
4. Add the number, and any new tables or columns, to `lib/expected-tables.ts`. Setup checks uses this list to tell a club when an update is missing.
5. Run the file in your test project's SQL Editor.

## Designing for everyone

- **Phones first:** Many members use the app on a phone, so check your change at that size. Make buttons and links at least 44 pixels tall.
- **Accessibility:** Label every field and button, use headings in order, and make sure everything works with a keyboard.
- **Plain words:** Write for someone who runs a book club, not for a developer.
