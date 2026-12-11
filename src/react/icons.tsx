// Line icons of the buttons, drawn in the text colour.

export const Icon = ({ path, size = 18 }: { path: string; size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d={path} />
  </svg>
);

const CORNERS = "M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5";
/** A cube: outline, then its three inner edges. */
const CUBE = "M12 3 20 7.5v9L12 21l-8-4.5v-9Z M12 12 4 7.5 M12 12l8-4.5 M12 12v9";

export const FitIcon = () => <Icon path={CORNERS} />;
export const FitSelectionIcon = () => <Icon path={`${CORNERS} M9 9h6v6H9Z`} />;
export const IsolateIcon = () => <Icon path="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z M12 2v3 M12 19v3 M2 12h3 M19 12h3" />;
export const ShowAllIcon = () => <Icon path="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z" />;
export const ScreenshotIcon = () => <Icon path="M4 8h3l2-3h6l2 3h3v11H4Z M12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" />;
export const FullscreenIcon = ({ on }: { on: boolean }) => (
  <Icon path={on ? "M9 4v5H4 M15 4v5h5 M20 15h-5v5 M4 15h5v5" : "M9 4H4v5 M15 4h5v5 M20 15v5h-5 M4 15v5h5 M4 4l5 5 M20 4l-5 5 M20 20l-5-5 M4 20l5-5"} />
);
export const WireframeIcon = () => <Icon path={CUBE} />;
export const ShadedIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
    <path d="M12 3 20 7.5v9L12 21l-8-4.5v-9Z" fill="currentColor" fillOpacity="0.2" />
    <path d="M12 12 4 7.5v9L12 21Z" fill="currentColor" fillOpacity="0.8" />
    <path d="M12 12l8-4.5" />
  </svg>
);
export const XrayIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" fill="none">
    <path d="M12 3 20 7.5v9L12 21l-8-4.5v-9Z" fill="currentColor" fillOpacity="0.2" />
    <path d="M12 12 4 7.5 M12 12l8-4.5 M12 12v9" strokeDasharray="2 2" strokeWidth="1.5" />
  </svg>
);
export const WarningIcon = () => <Icon path="M12 4 2.5 20h19Z M12 10v4.5 M12 17.5v.01" />;
