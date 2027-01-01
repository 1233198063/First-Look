import type { Device } from "./types";

export interface DevicePreset {
  label: string;
  viewport: { width: number; height: number };
  isMobile: boolean;
  hasTouch: boolean;
  userAgent?: string;
}

const IOS_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const IPAD_UA =
  "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

// deviceScaleFactor stays 1 everywhere so screenshot pixels == CSS pixels and
// DOM bounding boxes can be drawn straight onto the screenshot.
export const DEVICE_PRESETS: Record<Device, DevicePreset> = {
  desktop: { label: "Desktop · 1440", viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false },
  tablet: { label: "Tablet · 768", viewport: { width: 768, height: 1024 }, isMobile: true, hasTouch: true, userAgent: IPAD_UA },
  mobile: { label: "Mobile · 390", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: IOS_UA },
};
