import { useEffect, useState } from 'react';
import { WebView } from 'react-native-webview';
import { setDeviceUserAgent } from '@/services/userAgent';
import { logger } from '@/utils/logger';

// The probe lives only until the WebView reports its user agent (or the grace
// period ends): one message, no navigation, no cookies, nothing else.
const GRACE_MS = 8_000;

export function UserAgentProbe() {
  const [done, setDone] = useState(false);

  useEffect(() => {
    // Stops the moment the probe settles: a timer left armed after a successful
    // read logged a false timeout eight seconds later
    if (done) return;
    const timer = setTimeout(() => {
      logger.warn('lifecycle', 'User agent probe timed out; falling back');
      setDone(true);
    }, GRACE_MS);
    return () => clearTimeout(timer);
  }, [done]);

  if (done) return null;

  return (
    <WebView
      style={{ width: 0, height: 0, opacity: 0 }}
      source={{ html: '<html><body></body></html>' }}
      injectedJavaScript='window.ReactNativeWebView.postMessage(navigator.userAgent); true;'
      onMessage={(event) => {
        setDeviceUserAgent(event.nativeEvent.data ?? '');
        logger.debug('lifecycle', 'Device user agent captured');
        setDone(true);
      }}
      onError={() => {
        logger.warn('lifecycle', 'User agent probe failed; falling back');
        setDone(true);
      }}
      pointerEvents='none'
    />
  );
}
