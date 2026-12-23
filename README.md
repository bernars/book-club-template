# Book Club App

An app for running your own book club.

You'll set up your own version of the app, customized for your book club. The instructions here on GitHub will get you started, and then the app will guide you through the rest. You don't need to write any code.

## Features

- **Choose books together:** Suggest books to read together, indicate your interest in books members have suggested, and pick a book for an upcoming meeting with ranked-choice voting.
- **Plan meetings:** See the book selected for the next meeting, along with the date and host. Members can vote on meeting dates, volunteer to host meetings, and RSVP.
- **Get ready for upcoming meetings:** Get email reminders two weeks and two days before a scheduled meeting. Add book discussion questions and upvote the best ones.
- **Look back:** Rate the books you've read as a club and share your reactions.
- **Keep a personal shelf:** Track books you want to read, books you're reading now, and books you've finished, along with what you thought of them. You can import your books from Goodreads.

## What it costs

The app is free. The only thing you should need to pay for is a domain, a web address like example.com, so the app can send your club's emails. Many domains cost $10 to $20 a year.

The app relies on three services. As of December 2026, each has a free plan that should be enough for a small club:

- **Vercel** runs the app. Its free plan is only for personal or non-commercial use.
- **Supabase** stores your club's information. Its free plan doesn't include backups. Supabase pauses free databases that aren't being used, but your app checks its database every day, which should keep it running. If it does pause, Supabase will email you, and you can turn it back on from your Supabase account within a year.
- **Resend** sends your club's emails, up to 100 a day. A reminder to a club of 10 uses 10 of those.

## Before you start

You'll need:

- **Your personal email address.** You'll sign in with it, and replies to your club's emails will go to it, so members will be able to see it.
- **A GitHub account,** which will hold your version of the app. If you don't have one, [create a free account](https://github.com/signup) before you start.
- **A payment method** for your club's domain.

### Deciding what to share

Anyone who has your app's web address can see some of your club's information without signing in: members' names, meeting dates, hosts, RSVPs, books, ratings and reactions. They can't see members' email addresses, or anything a member has marked private.

Before you invite people, let them know what's visible. Some may prefer to use only a first name.

## Setting up your club

1. Select **Deploy** to open Vercel, the service that will run your app. Sign in with your GitHub account.

   [![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fbernars%2Fbook-club-template&project-name=your-club-name&repository-name=your-club-name&env=ORGANIZER_EMAIL%2CCRON_SECRET&envDescription=ORGANIZER_EMAIL%20is%20the%20email%20address%20you%27ll%20sign%20in%20to%20your%20app%20with.%20CRON_SECRET%20is%20a%20password%20you%20make%20up%2C%20with%20at%20least%2016%20characters.%20You%20won%27t%20need%20to%20type%20it%20again.&envLink=https%3A%2F%2Fgithub.com%2Fbernars%2Fbook-club-template%23setting-up-your-club&stores=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22supabase%22%2C%22productSlug%22%3A%22supabase%22%7D%5D)

2. Follow Vercel's steps to create your version of the app and its database. When Vercel asks for these things, enter:
   - **A name:** Replace `your-club-name` with your club's name, using hyphens instead of spaces. It will be part of your app's web address, like `brookside-books.vercel.app`.
   - **ORGANIZER_EMAIL:** The email address you'll sign in to your app with.
   - **CRON_SECRET:** A password you make up, with at least 16 characters. It protects your club's daily reminder emails. You won't need to type it again.
3. When Vercel is done, you'll see a page that says **Deployed to Production**. Select **Visit** to open your app, and bookmark it so you can find it again. Your app will guide you through signing in, setting up email, adding your club's details and inviting members.

## Getting help

If something isn't working, open **Admin** in your app, then select **Diagnostics** and **Setup checks**. The checks show what's wrong and how to fix it.

If that doesn't help, you can [report a problem on GitHub](https://github.com/bernars/book-club-template/issues). This is a personal project, so there's no promise of a reply or a fix.

Your version of the app won't change when this one is updated.

## For developers

You only need this section if you want to change the app's code.

The app uses [Next.js](https://nextjs.org), TypeScript, [Tailwind CSS](https://tailwindcss.com), [Supabase](https://supabase.com) and [Resend](https://resend.com), and runs on [Vercel](https://vercel.com).

### Running the app on your computer

You'll need Node.js 24 and a separate Supabase project for testing.

1. Clone this repository, then install the packages the app is built with, such as Next.js and React:

   ```bash
   git clone https://github.com/bernars/book-club-template.git
   cd book-club-template
   npm install
   ```

2. Copy `.env.local.example` to a new file called `.env.local`, and follow the notes in the file to fill it in. You can leave out the Resend settings.
3. In Supabase's SQL Editor, run `supabase/schema.sql` to create the tables. To add a made-up club to try the app with, replace `admin@example.com` in `supabase/seed.sql` with your own email address, then run that file too.
4. In your Supabase project's sign-in settings, add `http://localhost:3000/auth/callback` as an allowed redirect URL.
5. Check your setup, then start the app:

   ```bash
   npm run check-setup
   npm run dev
   ```

6. Open `http://localhost:3000`.

### Making changes

See the [contributing guide](CONTRIBUTING.md) for how the code is organized and which checks to run.

## License

You can use, change and share this app for free, as long as it's not for commercial purposes. You can't sell it or use it to run a paid service. See the [license](LICENSE.md) for the full terms.
