import { Geist_Mono } from 'next/font/google'
import { GoogleAnalytics, GoogleTagManager } from '@next/third-parties/google'
import { GA_ID, GTM_ID } from '@/config/analytics'
import { getDeploymentId } from '@/config/deployment.mjs'
import { THEME_CLOCK_SCRIPT } from '@/lib/dayNightTheme'
import ClientLayout from '../components/ClientLayout'
import ServiceWorkerRegistry from '../components/ServiceWorkerRegistry'
import AppUpdate from '../components/AppUpdate'
import InternalLinkRouter from '../components/InternalLinkRouter'
import ExternalLinkGuard from '../components/ExternalLinkGuard'
import ReferralCapture from '../components/ReferralCapture'
import './Globals.scss'
import './../styles/Global.scss'

// Tag Manager and Analytics load after hydration, on the live site only
const ANALYTICS = process.env.NODE_ENV === 'production'

// The release this page was built from, for AppUpdate to compare with the live one
const BUILD_ID = getDeploymentId() ?? null

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
})

export const metadata = {
  // Base URL for absolute paths
  metadataBase: new URL(process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000'),

  title: {
    template: `${process.env.NEXT_PUBLIC_NAME} | %s`,
    default: process.env.NEXT_PUBLIC_NAME || 'Hup',
  },

  description: process.env.NEXT_PUBLIC_DESCRIPTION,

  // Keywords handling
  keywords: Array.isArray(process.env.NEXT_PUBLIC_KEYWORDS)
    ? process.env.NEXT_PUBLIC_KEYWORDS
    : (process.env.NEXT_PUBLIC_KEYWORDS || '').split(',').map((k) => k.trim()),

  authors: [{ name: process.env.NEXT_PUBLIC_AUTHOR, url: process.env.NEXT_PUBLIC_AUTHOR_URL }],
  creator: process.env.NEXT_PUBLIC_CREATOR,
  category: process.env.NEXT_PUBLIC_CATEGORY || 'Technology',

  // Canonical link to prevent duplicate content issues
  alternates: {
    canonical: '/',
  },

  // Open Graph
  openGraph: {
    title: process.env.NEXT_PUBLIC_NAME,
    description: process.env.NEXT_PUBLIC_DESCRIPTION,
    url: process.env.NEXT_PUBLIC_BASE_URL,
    siteName: process.env.NEXT_PUBLIC_NAME,
    type: 'website',
    locale: 'en_US',
    images: [
      {
        url: '/open-graph.png',
        width: 1200,
        height: 630,
        alt: `${process.env.NEXT_PUBLIC_NAME} Open Graph Image`,
      },
    ],
  },

  // Twitter Card
  twitter: {
    card: 'summary_large_image',
    site: process.env.NEXT_PUBLIC_TWITTER_SITE || '@hupsocial',
    creator: process.env.NEXT_PUBLIC_TWITTER_CREATOR || '@atenyun',
  },

  // Robots
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },

  // Icons (Replaces manual <link> tags in HTML). The manifest link is emitted by
  // app/manifest.js — declaring it here too would override that route with a stale copy.
  icons: {
    icon: [
      { url: '/favicon-96x96.png', sizes: '96x96', type: 'image/png' },
      { url: '/favicon.svg', type: 'image/svg+xml' },
    ],
    apple: '/apple-touch-icon.png',
  },

  // Format detection
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },

  // Custom meta tags
  other: {
    'apple-mobile-web-app-title': 'Hup',
  },
}

export const viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: process.env.NEXT_PUBLIC_THEME_COLOR_LIGHT || '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: process.env.NEXT_PUBLIC_THEME_COLOR_DARK || '#000000' },
  ],
  width: 'device-width',
  initialScale: 1,
  // Locked like a native app: iOS zooms into any focused field under 16px and never zooms back
  // out, so the page sat magnified after the keyboard closed. The media viewers run their own
  // pinch zoom (useMediaZoom), which this doesn't touch.
  maximumScale: 1,
  userScalable: false,
}

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={geistMono.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_CLOCK_SCRIPT }} />
      </head>
      {ANALYTICS && <GoogleTagManager gtmId={GTM_ID} />}
      <body>
        <ServiceWorkerRegistry />
        <AppUpdate buildId={BUILD_ID} />
        <InternalLinkRouter />
        <ExternalLinkGuard />
        <ReferralCapture />
        <ClientLayout>{children}</ClientLayout>
      </body>
      {ANALYTICS && <GoogleAnalytics gaId={GA_ID} />}
    </html>
  )
}
