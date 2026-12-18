import {
  AirplaneTilt, ArrowUUpLeft, Bank, Bed, Bus, Cardholder, Camera as PCamera, ClipboardText, DownloadSimple, ForkKnife, Images, Keyboard as PKeyboard,
  MaskHappy, QrCode, Sun, TrainSimple, UploadSimple, WifiHigh, X,
  type Icon,
} from "@phosphor-icons/react";
import type { Category } from "../categories";

/** Phosphor, light weight: thin strokes that sit with the print look. */
const w = "light" as const;
type P = { size?: number };
const make = (I: Icon, def = 22) => ({ size = def }: P) => <I size={size} weight={w} aria-hidden />;

export const Close = make(X, 20);
export const Photos = make(Images, 24);
export const Camera = make(PCamera, 24);
export const Clipboard = make(ClipboardText, 24);
export const Keyboard = make(PKeyboard, 24);
export const Download = make(DownloadSimple, 18);
export const Upload = make(UploadSimple, 18);
export const Undo = make(ArrowUUpLeft, 18);
export const Bright = make(Sun, 22);

const BY_CATEGORY: Record<Category, Icon> = {
  train: TrainSimple,
  transit: Bus,
  flight: AirplaneTilt,
  sight: Bank,
  food: ForkKnife,
  event: MaskHappy,
  stay: Bed,
  card: Cardholder,
  wifi: WifiHigh,
  other: QrCode,
};

export const CategoryIcon = ({ id, size = 18 }: { id: Category; size?: number }) => {
  const I = BY_CATEGORY[id] ?? QrCode;
  return <I size={size} weight={w} aria-hidden />;
};

const isApple = () => typeof navigator !== "undefined" && /iPhone|iPad|iPod|Macintosh/i.test(navigator.userAgent || "");

/** Platform share SVG: box + arrow up on Apple devices, three-node network elsewhere (Android, etc.). */
export const ShareIcon = ({ size = 20 }: P) =>
  isApple() ? (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 3v12" />
      <path d="M7.5 7.5 12 3l4.5 4.5" />
      <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
    </svg>
  ) : (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="18" cy="5" r="2.75" />
      <circle cx="6" cy="12" r="2.75" />
      <circle cx="18" cy="19" r="2.75" />
      <path d="M8.4 10.6 15.6 6.4" />
      <path d="M8.4 13.4 15.6 17.6" />
    </svg>
  );

/** Crisp thin chevron-right SVG for the SlideToUse thumb. */
export const SlideArrow = ({ size = 18 }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 12h14" />
    <path d="m13 6 6 6-6 6" />
  </svg>
);

/** Crisp thin checkmark SVG shown when SlideToUse reaches the confirm zone. */
export const SlideCheck = ({ size = 18 }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);
