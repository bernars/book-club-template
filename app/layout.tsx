import { clubName } from '@/lib/utils'
import { getClubSettings } from '@/lib/data-server'
import { getWaitingOrganizer } from '@/lib/organizer'
import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import Nav from "@/components/Nav";
import { MemberProvider } from "@/lib/MemberContext";
import { ClubSettingsProvider } from "@/lib/ClubSettingsContext";
import ReportProblemButton from "@/components/ReportProblemButton";
import PendingJoinBanner from "@/components/PendingJoinBanner";
import { reportsGoToGitHub } from '@/lib/problem-reports'
import SetupRedirect from "@/components/SetupRedirect";
import HideOnSetup from "@/components/HideOnSetup";

// Every page renders fresh on every request (#235). This layout reads the club
// settings on the server, and pages read club data, so any caching serves a
// stale copy: with `revalidate = 60` changes took up to a minute to appear, and
// a page Next.js prerendered as static kept its build-time settings until the
// next deploy. Set once here so it covers every page, including new ones.
export const dynamic = 'force-dynamic'

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

export async function generateMetadata(): Promise<Metadata> {
  const name = clubName(await getClubSettings());
  return {
    title: name,
    description: `${name} — meetings, books, and more`,
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const settings = await getClubSettings();
  const waitingForOrganizer = (await getWaitingOrganizer(settings.setup_completed_at)) !== null;
  return (
    <html lang="en" className={inter.variable}>
      <body className="min-h-screen antialiased">
        <ClubSettingsProvider value={settings}>
          <MemberProvider>
            <SetupRedirect waitingForOrganizer={waitingForOrganizer} />
            <HideOnSetup>
              <Nav />
              <PendingJoinBanner />
            </HideOnSetup>
            <main>
              {children}
            </main>
            <HideOnSetup>
              <ReportProblemButton membersOnly={!reportsGoToGitHub()} />
            </HideOnSetup>
          </MemberProvider>
        </ClubSettingsProvider>
      </body>
    </html>
  );
}
