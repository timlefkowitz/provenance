import type { Metadata, Viewport } from "next";
import type { JwtPayload } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { Cinzel, Cormorant_Garamond, Libre_Caslon_Text, Fraunces, JetBrains_Mono, Inter_Tight } from "next/font/google";
import "./globals.css";

import { Toaster } from "@kit/ui/sonner";
import { getSupabaseServerClient } from "@kit/supabase/server-client";
import { RootProviders } from "~/components/root-providers";
import { OnboardingGuard } from "~/components/onboarding-guard";

import { Navigation } from "~/components/navigation";
import { GalleryProfileNotification } from "~/components/gallery-profile-notification";
import { ClientAnalytics } from "~/components/client-analytics";
import { GoogleTagManager } from "~/components/google-tag-manager";
import { CookieConsentBanner } from "~/components/cookie-consent-banner";
import { LegalModalProvider } from "~/components/legal/legal-modal-context";
import { AiConsentProvider } from "~/components/ai-consent/ai-consent-provider";
import { StreakActivityTracker } from "~/components/streak-activity-tracker";
import { PresenceTracker } from "~/components/presence-tracker";
import { UtmCapture } from "~/components/utm-capture";
import { TrialBanner } from "~/components/trial-banner";
import { TacoBubble } from "~/components/taco-bubble";
import { NativeInit } from "~/components/native-init";
import { PasskeyPrompt } from "~/components/passkey-prompt";
import { PushNotificationsManager } from "~/components/push-notifications-manager";
import { AppLock } from "~/components/app-lock";
import { NativeTabBar } from "~/components/native-tab-bar";
import { AppSplash } from "~/components/app-splash";
import { LAUNCH_LINK_SCRIPT } from '~/lib/capacitor/incoming-link';
import { AppLinkInterceptor } from "~/components/app-link-interceptor";
import { createI18nServerInstance } from "~/lib/i18n/i18n.server";
import { getPublicSiteOrigin } from "~/lib/seo/public-site-origin";
import { cn } from "@kit/ui/utils";
import { COOKIE_CONSENT_COOKIE, parseCookieConsent } from "~/lib/cookie-consent";
import { NATIVE_PLATFORM_COOKIE, isNativeAppRequest } from "~/lib/capacitor/native-platform-cookie";

const cinzel = Cinzel({
  variable: "--font-cinzel",
  subsets: ["latin"],
  display: "swap",
});

const cormorant = Cormorant_Garamond({
  variable: "--font-cormorant",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
  display: "swap",
});

const caslon = Libre_Caslon_Text({
  variable: "--font-caslon",
  subsets: ["latin"],
  weight: ["400", "700"],
  style: ["normal", "italic"],
  display: "swap",
});

const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
  weight: ["300", "400", "500"],
  style: ["normal", "italic"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
});

const interTight = Inter_Tight({
  variable: "--font-inter-tight",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(getPublicSiteOrigin()),
  title: "Provenance | A Journal of Art, Objects & Their Histories",
  description: "Verified provenance entries and immutable historical timelines on Avalanche.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
    apple: "/icons/icon-192.png",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Provenance",
  },
  formatDetection: {
    telephone: false,
  },
};

// Viewport tuned for the latest mobile devices (iPhone 14/15/16 Pro Dynamic
// Island, iPhone 16/16 Plus/16 Pro Max, Pixel 8/9 Pro, Galaxy S24/S25, foldables).
// `viewportFit: "cover"` allows safe-area-inset-* env() values to take effect so
// the sticky nav and bottom toolbar respect the notch and home indicator.
// The iOS app locks scale at 1: WKWebView honours it (unlike Safari), so a pinch
// or focusing a small-font input can't zoom the whole shell. The web keeps
// pinch-zoom for accessibility.
export async function generateViewport(): Promise<Viewport> {
  const cookieStore = await cookies();
  const isNativeApp = isNativeAppRequest(cookieStore.get(NATIVE_PLATFORM_COOKIE)?.value);

  return {
    width: "device-width",
    initialScale: 1,
    maximumScale: isNativeApp ? 1 : 5,
    ...(isNativeApp ? { userScalable: false } : {}),
    viewportFit: "cover",
    themeColor: [
      { media: "(prefers-color-scheme: light)", color: "#FAFAFA" },
      { media: "(prefers-color-scheme: dark)", color: "#111111" },
    ],
  };
}

// Ensure this layout is always rendered dynamically since we access headers/cookies
export const dynamic = 'force-dynamic';

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Get the current language from server-side i18n (reads from cookie)
  // Wrap in try-catch to prevent layout crash on Vercel (e.g. i18n/cookies edge cases)
  let currentLang = 'en';
  let initialUser: JwtPayload | null = null;

  const VALID_THEMES = new Set(['parchment', 'light', 'dark', 'system']);
  const cookieStore = await cookies();
  const themeCookie = cookieStore.get('theme')?.value;
  const currentTheme = themeCookie && VALID_THEMES.has(themeCookie) ? themeCookie : 'light';
  const initialCookieConsent = parseCookieConsent(cookieStore.get(COOKIE_CONSENT_COOKIE)?.value);
  const isNativeApp = isNativeAppRequest(cookieStore.get(NATIVE_PLATFORM_COOKIE)?.value);

  // Read the per-request nonce forwarded by middleware so it can be passed to
  // GoogleTagManager (and Next.js will propagate it to its own inline scripts).
  const headerStore = await headers();
  const nonce = headerStore.get('x-nonce') ?? undefined;
  // Set by middleware when a creator site (<handle>.provenance.guru or a custom
  // domain) is served: render the site alone, without any platform chrome.
  const isCreatorSite = Boolean(headerStore.get('x-site-handle'));

  if (isCreatorSite) {
    return (
      <html lang="en" className="light" suppressHydrationWarning>
        <body
          className={`${cinzel.variable} ${cormorant.variable} ${caslon.variable} ${fraunces.variable} ${jetbrainsMono.variable} ${interTight.variable} antialiased overflow-x-hidden`}
        >
          <RootProviders lang="en" theme="light">
            {children}
          </RootProviders>
          <Toaster position="bottom-center" />
        </body>
      </html>
    );
  }

  try {
    const i18n = await createI18nServerInstance();
    currentLang = i18n.language || 'en';

    const client = getSupabaseServerClient();
    const {
      data: { user },
      error: authError,
    } = await client.auth.getUser();

    if (authError) {
      // AuthSessionMissingError is expected for unauthenticated visitors — not a real error.
      if (authError.name !== 'AuthSessionMissingError') {
        console.error('[Provenance] RootLayout auth.getUser failed', authError);
      }
    } else if (user) {
      initialUser = {
        ...user,
        sub: user.id,
      } as unknown as JwtPayload;
    }
  } catch (err) {
    console.error('[Provenance] RootLayout init failed, using safe defaults:', err);
  }

  if (process.env.NEXT_PUBLIC_DEBUG_APP === '1') {
    console.debug('[Provenance] RootLayout render', { currentLang });
  }

  return (
    <html
      lang={currentLang}
      className={cn(currentTheme)}
      suppressHydrationWarning
    >
      {isNativeApp && (
        <head>
          {/* Opens a scanned / tapped link before the landing page starts up. */}
          <script nonce={nonce} dangerouslySetInnerHTML={{ __html: LAUNCH_LINK_SCRIPT }} />
        </head>
      )}
      <GoogleTagManager nonce={nonce} />
      <body
        className={`${cinzel.variable} ${cormorant.variable} ${caslon.variable} ${fraunces.variable} ${jetbrainsMono.variable} ${interTight.variable} antialiased overflow-x-hidden`}
      >
        <RootProviders lang={currentLang} theme={currentTheme}>
          <LegalModalProvider>
            <AiConsentProvider>
              <OnboardingGuard>
                <AppSplash />
                <AppLinkInterceptor />
                <Navigation initialUser={initialUser} />
                <NativeInit userId={initialUser?.sub ?? null} />
                <PushNotificationsManager userId={initialUser?.sub ?? null} />
                <AppLock userId={initialUser?.sub ?? null} />
                <PasskeyPrompt userId={initialUser?.sub ?? null} />
                <TrialBanner />
                <StreakActivityTracker />
                <PresenceTracker />
                <UtmCapture />
                <GalleryProfileNotification />
                {children}
                <NativeTabBar />
                <TacoBubble isSignedIn={!!initialUser} />
              </OnboardingGuard>
              <CookieConsentBanner initialConsent={initialCookieConsent} isNativeApp={isNativeApp} />
            </AiConsentProvider>
          </LegalModalProvider>
        </RootProviders>
        {/* bottom-* avoids Sonner’s full-width top layer (z-index ~1e9) covering the sticky nav on mobile */}
        <Toaster position="bottom-center" offset="calc(var(--tabbar-h, 0px) + env(safe-area-inset-bottom, 0px) + 1rem)" />
        <ClientAnalytics />
      </body>
    </html>
  );
}
