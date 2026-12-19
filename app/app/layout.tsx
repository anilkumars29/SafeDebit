import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "SafeDebit",
  applicationName: "SafeDebit",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "SafeDebit",
    statusBarStyle: "black-translucent", // blue header runs under the notch
  },
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
  },
  other: {
    // Next emits only the standard tag; older iOS needs the Apple-prefixed one
    "apple-mobile-web-app-capable": "yes",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#002E6E",
};

export default function PhoneLayout({ children }: LayoutProps<"/app">) {
  return <div className="phone-root flex flex-1 flex-col bg-page text-ink">{children}</div>;
}
