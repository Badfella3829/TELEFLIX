import type { Metadata } from 'next';
import { Outfit, Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const outfit = Outfit({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-display',
  display: 'swap',
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'TeleFlix — Telegram Channel Cinema Player',
  description:
    'Netflix-style streaming player automatically synced with your Telegram channel uploads, titles, captions, and metadata.',
  openGraph: {
    title: 'TeleFlix — Telegram Channel Cinema Player',
    description:
      'Netflix-style streaming player automatically synced with your Telegram channel uploads, titles, captions, and metadata.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'TeleFlix — Telegram Channel Cinema Player',
    description:
      'Netflix-style streaming player automatically synced with your Telegram channel uploads, titles, captions, and metadata.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${outfit.variable} ${jakarta.variable} ${jetbrainsMono.variable} dark`}
    >
      <body
        suppressHydrationWarning
        className="bg-[#08080A] text-[#F4F4F5] font-sans antialiased selection:bg-[#E50914] selection:text-white overflow-x-hidden"
      >
        {children}
      </body>
    </html>
  );
}
