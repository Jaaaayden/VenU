import { ScrollViewStyleReset, useServerDocumentContext } from 'expo-router/html';
import { type PropsWithChildren } from 'react';

// Web only: the root HTML for every page during static rendering (runs in Node, no DOM).
// `viewport-fit=cover` makes phone browsers report the status-bar and home-indicator areas as
// env(safe-area-inset-*), which the SafeAreaProvider in _layout.tsx turns into insets.
// iOS Safari zooms the page into any text field under 16px when it gets focus (ours are 15px, and
// the language picker focuses its search on open). `maximum-scale=1` stops that; iOS still lets
// people pinch-zoom the page. Only on iOS (iPadOS reports itself as a Mac with touch): Android
// Chrome would also block pinch zoom.
const IOS_NO_FOCUS_ZOOM = `(function(){var n=navigator;if(!/iPad|iPhone|iPod/.test(n.userAgent)&&!(n.platform==='MacIntel'&&n.maxTouchPoints>1))return;var m=document.querySelector('meta[name=viewport]');if(m)m.content+=', maximum-scale=1';})();`;

export default function Root({ children }: PropsWithChildren) {
  const { headNodes, bodyNodes, htmlAttributes, bodyAttributes } = useServerDocumentContext();

  return (
    <html lang="en" {...htmlAttributes}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover" />
        <script dangerouslySetInnerHTML={{ __html: IOS_NO_FOCUS_ZOOM }} />
        <ScrollViewStyleReset />
        {/* Each app font file is one weight, drawn at that weight (Face in constants/theme.ts): never
            thicken it into a fake bold when a style asks for more. `manipulation` turns off the
            browser's double-tap zoom (and its tap delay) and keeps pinch zoom. */}
        <style dangerouslySetInnerHTML={{ __html: '*{font-synthesis-weight:none}html,body{touch-action:manipulation}' }} />
        {headNodes}
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
