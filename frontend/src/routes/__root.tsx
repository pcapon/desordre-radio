import {
    HeadContent,
    Scripts,
    createRootRouteWithContext,
} from '@tanstack/react-router'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'
import { TanStackDevtools } from '@tanstack/react-devtools'
import Footer from '../components/Footer'
import Header from '../components/Header'
import { PlayerProvider } from '../lib/player/player-context'
import { RadioPlayer } from '../components/player/RadioPlayer'
import { ChromaticAberrationFilter } from '../components/SlicedImage'

import TanStackQueryDevtools from '../integrations/tanstack-query/devtools'

import appCss from '../styles.css?url'

import type { QueryClient } from '@tanstack/react-query'
import { defaultMeta, urlTags } from '@/lib/seo'
import { Fragment } from 'react'
import { useLocale } from '@/lib/i18n'

interface MyRouterContext {
  queryClient: QueryClient
}

const THEME_INIT_SCRIPT = `(function(){try{var stored=window.localStorage.getItem('theme');var mode=(stored==='light'||stored==='dark'||stored==='auto')?stored:'auto';var prefersDark=window.matchMedia('(prefers-color-scheme: dark)').matches;var resolved=mode==='auto'?(prefersDark?'dark':'light'):mode;var root=document.documentElement;root.classList.remove('light','dark');root.classList.add(resolved);if(mode==='auto'){root.removeAttribute('data-theme')}else{root.setAttribute('data-theme',mode)}root.style.colorScheme=resolved;}catch(e){}})();`

export const Route = createRootRouteWithContext<MyRouterContext>()({
  head: ({ matches }) => {
    // og:url / canonical / hreflang follow the deepest match, set once here
    // (link tags are not deduped across routes, meta tags are).
    const url = urlTags(matches[matches.length - 1]?.pathname ?? '/')
    return {
      meta: [
        {
          charSet: 'utf-8',
        },
        {
          name: 'viewport',
          content: 'width=device-width, initial-scale=1',
        },
        ...defaultMeta(),
        ...url.meta,
      ],
      links: [
        ...url.links,
        {
          rel: 'stylesheet',
          href: appCss,
        },
        // The one-colour black "d" on its orange tile; the .ico is
        // the fallback for browsers without SVG favicons.
        { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
        { rel: 'icon', href: '/favicon.ico', sizes: '48x48' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
        { rel: 'manifest', href: '/manifest.json' },
      ],
    }
  },
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  const locale = useLocale()

  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <HeadContent />
      </head>
      <body className="font-sans antialiased [overflow-wrap:anywhere]">
        <ChromaticAberrationFilter />
        <PlayerProvider>
          {/* A language switch remounts the UI so every string is re-read in
              the new locale. PlayerProvider (audio element + SoundCloud
              iframe) sits above the key, so playback is not interrupted. */}
          <Fragment key={locale}>
            <Header />
            {children}
            <Footer />
            <RadioPlayer />
          </Fragment>
        </PlayerProvider>
        <TanStackDevtools
          config={{
            position: 'bottom-right',
            // The floating trigger sat on top of the player's volume control.
            // Open the devtools with Ctrl+~ instead.
            triggerHidden: true,
          }}
          plugins={[
            {
              name: 'Tanstack Router',
              render: <TanStackRouterDevtoolsPanel />,
            },
            TanStackQueryDevtools,
          ]}
        />
        <Scripts />
      </body>
    </html>
  )
}
