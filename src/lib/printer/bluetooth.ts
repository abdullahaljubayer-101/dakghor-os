// Direct printing to the MP-58T (TSC/TSPL label printer) from Chrome over Bluetooth (BLE).
// Ported from the invoice-printer app. No pairing needed: pick the printer in Chrome's popup.
import { toMonoBytes, type LabelSize } from "./render";

export interface PrintSettings extends LabelSize {
  gapMm: number;
  flip: boolean; // rotate 180 degrees if the label comes out upside down
  density: number; // TSPL 0-15
  shiftMm: number; // vertical fine-tune: + moves print down, - moves up
}

// GATT services commonly used by cheap thermal/label printers for their data channel
const BLE_SERVICES: BluetoothServiceUUID[] = [
  0x18f0,
  0xff00,
  0xffe0,
  0xfee7,
  0xae30,
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "0000ff00-0000-1000-8000-00805f9b34fb",
];

interface Transport {
  name: string;
  kind: "ble";
  write(data: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const support = {
  ble: typeof navigator !== "undefined" && "bluetooth" in navigator,
};

export async function connectBluetooth(onDisconnect: () => void): Promise<Transport> {
  const device = await navigator.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: BLE_SERVICES,
  });
  device.addEventListener("gattserverdisconnected", onDisconnect);
  const server = await device.gatt!.connect();

  let ch: BluetoothRemoteGATTCharacteristic | null = null;
  const services = await server.getPrimaryServices().catch(() => [] as BluetoothRemoteGATTService[]);
  for (const s of services) {
    const chars = await s.getCharacteristics().catch(() => [] as BluetoothRemoteGATTCharacteristic[]);
    ch = chars.find((c) => c.properties.writeWithoutResponse) ?? chars.find((c) => c.properties.write) ?? null;
    if (ch) break;
  }
  if (!ch) {
    server.disconnect();
    throw new Error(
      "Connected, but no printable channel found on this Bluetooth device.",
    );
  }
  const c = ch;
  const noResp = c.properties.writeWithoutResponse;
  const CHUNK = 180;
  return {
    name: device.name || "Bluetooth printer",
    kind: "ble",
    async write(data) {
      for (let i = 0; i < data.length; i += CHUNK) {
        const part = data.slice(i, i + CHUNK);
        if (noResp) {
          await c.writeValueWithoutResponse(part);
          await sleep(8); // let the printer's small buffer drain
        } else await c.writeValueWithResponse(part);
      }
    },
    async close() {
      device.removeEventListener("gattserverdisconnected", onDisconnect);
      server.disconnect();
    },
  };
}


const enc = (s: string) => new TextEncoder().encode(s);

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** TSPL: label mode with gap detection, so each invoice fills exactly one 50x80 sticker. */
export function buildTspl(canvas: HTMLCanvasElement, s: PrintSettings): Uint8Array {
  // Always send the full fixed-height image: this printer lines up the image's bottom edge
  // with a fixed point near the sticker's end, so the bottom margin must be part of the image.
  const { bytesPerRow, data } = toMonoBytes(canvas, 0); // TSPL: 0 = print dot
  const rows = canvas.height;
  return concat([
    enc(
      `SIZE ${s.widthMm} mm,${s.heightMm} mm\r\n` +
        `GAP ${s.gapMm} mm,0 mm\r\n` +
        `DIRECTION ${s.flip ? 0 : 1},0\r\n` +
        `REFERENCE 0,0\r\n` +
        `SHIFT ${Math.round(s.shiftMm * 8)}\r\n` +
        `DENSITY ${s.density}\r\n` +
        `CLS\r\n` +
        `BITMAP 0,0,${bytesPerRow},${rows},0,`,
    ),
    data,
    enc(`\r\nPRINT 1,1\r\n`),
  ]);
}


export type { Transport };
