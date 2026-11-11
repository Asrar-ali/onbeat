import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible_Next } from "next/font/google";
import { AccessGate } from "@/components/access-gate";
import { ErrorBoundary } from "@/components/error-boundary";
import { ErrorReporter } from "@/components/error-reporter";
import { SwRegister } from "@/components/sw-register";
import "./globals.css";

const atkinson = Atkinson_Hyperlegible_Next({
  subsets: ["latin", "latin-ext"],
  variable: "--font-atkinson",
  display: "swap",
});

export const metadata: Metadata = {
  title: "OnBeat",
  description: "Suggested spoken replies for people who communicate by typing.",
  // iOS ignores the manifest icons; it wants a PNG (180 x 180, square: iOS rounds the corners itself).
  icons: { apple: { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" } },
};

export const viewport: Viewport = {
  // An open on-screen keyboard shrinks the page, so the reply tray stays above it.
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#EEF1F4" },
    { media: "(prefers-color-scheme: dark)", color: "#101826" },
  ],
};

// Applies a saved theme before first paint so the page doesn't flash.
const THEME_SCRIPT = `try{var t=localStorage.getItem("onbeat:theme");if(t&&t!=="system")document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // suppressHydrationWarning: THEME_SCRIPT may add data-theme before hydration.
    <html lang="en" className={atkinson.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-dvh antialiased">
        <a href="#replies" className="skip-link">
          Skip to replies
        </a>
        <AccessGate>
          <ErrorBoundary emergency>{children}</ErrorBoundary>
        </AccessGate>
        <ErrorReporter />
        <SwRegister />
      </body>
    </html>
  );
}
