// Draws one invoice sticker at 203 dpi. Ported from the invoice-printer app (same layout).

export interface InvoiceCompany {
  name: string;
  website: string;
  footer: string;
}

export interface InvoiceItem {
  name: string;
  qty: number | null;
  price: string | null;
}

export interface InvoiceData {
  invoice: string; // order number, e.g. LB1441
  parcelId: string; // Steadfast consignment ID
  trackingCode: string;
  recipientName: string;
  recipientPhone: string;
  cod: number; // 0 = paid
  items: InvoiceItem[];
}

type Order = InvoiceData;
type Item = InvoiceItem;
type Company = InvoiceCompany;

export interface LabelSize {
  widthMm: number; // sticker width
  heightMm: number; // sticker height (sent to the printer as SIZE)
  printHeightMm: number; // height of the printed invoice image (fixed layout)
  headWidthMm: number; // printable width of the print head (58mm printers = 48mm)
  marginLeftMm: number;
  marginRightMm: number;
  marginTopMm: number;
  marginBottomMm: number;
}

export const DOTS_PER_MM = 8; // 203 dpi thermal head

const FONT = 'Arial, "Helvetica Neue", Helvetica, sans-serif';
const SMALL = 22; // ~2.75mm - fixed sections
const BIG = 30; // ~3.75mm - fixed sections
const ITEM_MAX = 22; // product list starts at SMALL and shrinks if needed
const ITEM_MIN = 12;

type Box = { l: number; r: number; t: number; b: number };

/**
 * Fixed layout: header block at the top, payment + footer pinned to the bottom,
 * and only the product list in between shrinks to fit.
 */
export function renderInvoice(order: Order, company: Company, size: LabelSize): HTMLCanvasElement {
  const W = Math.round(Math.min(size.widthMm, size.headWidthMm) * DOTS_PER_MM);
  const H = Math.round(size.printHeightMm * DOTS_PER_MM);
  const m: Box = {
    l: Math.round(size.marginLeftMm * DOTS_PER_MM),
    r: W - Math.round(size.marginRightMm * DOTS_PER_MM),
    t: Math.round(size.marginTopMm * DOTS_PER_MM),
    b: H - Math.round(size.marginBottomMm * DOTS_PER_MM),
  };
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#000";
  ctx.textBaseline = "top";

  const pen = new Pen(ctx, m);

  // ---- Top (fixed) ----
  pen.y = m.t;
  pen.text(company.name, BIG, true, "center");
  if (company.website) pen.text(company.website, SMALL, false, "center");
  pen.rule();
  pen.row("Invoice", order.invoice, SMALL);
  pen.row("Parcel ID", order.parcelId || "-", SMALL);
  pen.row("TC", order.trackingCode || "-", SMALL);
  // Fixed height: each of these is always exactly one line
  pen.rule();
  pen.line(order.recipientName || "-", BIG, true);
  pen.line(order.recipientPhone || "-", BIG, true);
  pen.rule();
  const itemsTop = pen.y;

  // ---- Bottom (fixed, pinned to the bottom edge) ----
  const bottomH = pen.measure(() => {
    pen.rule();
    pen.paymentLine(order, BIG);
    if (company.footer) {
      pen.rule();
      pen.text(company.footer, SMALL, false, "center");
    }
  });
  const itemsBottom = m.b - bottomH;
  pen.y = itemsBottom;
  pen.rule();
  pen.paymentLine(order, BIG);
  if (company.footer) {
    pen.rule();
    pen.text(company.footer, SMALL, false, "center");
  }

  // ---- Products (dynamic) ----
  const avail = itemsBottom - itemsTop;
  let fs = ITEM_MAX;
  while (fs > ITEM_MIN && pen.measure(() => pen.items(order.items, fs)) > avail) fs--;
  pen.y = itemsTop;
  pen.items(order.items, fs, itemsBottom);

  return canvas;
}

class Pen {
  y = 0;
  private draw = true;
  constructor(
    private ctx: CanvasRenderingContext2D,
    private m: Box,
  ) {}

  private get inner() {
    return this.m.r - this.m.l;
  }
  private font(px: number, bold: boolean) {
    return `${bold ? "bold " : ""}${px}px ${FONT}`;
  }
  private lh(px: number) {
    return Math.round(px * 1.22);
  }
  private width(s: string, px: number, bold: boolean) {
    this.ctx.font = this.font(px, bold);
    return this.ctx.measureText(s).width;
  }
  private put(s: string, x: number, px: number, bold: boolean) {
    if (!this.draw) return;
    this.ctx.font = this.font(px, bold);
    this.ctx.fillText(s, x, this.y);
  }

  /** Run fn without drawing and return the height it would use. */
  measure(fn: () => void): number {
    const y0 = this.y;
    const d = this.draw;
    this.draw = false;
    fn();
    const h = this.y - y0;
    this.y = y0;
    this.draw = d;
    return h;
  }

  wrap(text: string, px: number, bold: boolean, max: number): string[] {
    const lines: string[] = [];
    let cur = "";
    for (const w of text.split(/\s+/)) {
      const t = cur ? cur + " " + w : w;
      if (this.width(t, px, bold) <= max || !cur) cur = t;
      else {
        lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);
    return lines.flatMap((l) => {
      if (this.width(l, px, bold) <= max) return [l];
      const out: string[] = [];
      let s = "";
      for (const ch of l) {
        if (this.width(s + ch, px, bold) > max && s) {
          out.push(s);
          s = ch;
        } else s += ch;
      }
      if (s) out.push(s);
      return out;
    });
  }

  text(s: string, px: number, bold: boolean, align: "left" | "center" = "left") {
    for (const line of this.wrap(s, px, bold, this.inner)) {
      const w = this.width(line, px, bold);
      this.put(line, align === "center" ? this.m.l + (this.inner - w) / 2 : this.m.l, px, bold);
      this.y += this.lh(px);
    }
  }

  /** Always one line: shrinks this line only if it would not fit the width. */
  line(s: string, px: number, bold: boolean, align: "left" | "center" = "left") {
    let f = px;
    while (f > 12 && this.width(s, f, bold) > this.inner) f--;
    const w = this.width(s, f, bold);
    const x = align === "center" ? this.m.l + (this.inner - w) / 2 : this.m.l;
    const y = this.y;
    this.y += Math.round((px - f) / 2); // keep it vertically centred in its slot
    this.put(s, x, f, bold);
    this.y = y + this.lh(px);
  }

  /** label normal on the left, value bold on the right; always one line (value shrinks if too wide) */
  row(label: string, value: string, px: number) {
    const lw = this.width(label, px, false);
    let f = px;
    while (f > 12 && lw + this.width(value, f, true) + 10 > this.inner) f--;
    const vw = this.width(value, f, true);
    const y = this.y;
    this.put(label, this.m.l, px, false);
    this.y += Math.round((px - f) / 2);
    this.put(value, this.m.r - vw, f, true);
    this.y = y + this.lh(px);
  }

  rule() {
    this.y += 4;
    if (this.draw) for (let x = this.m.l; x < this.m.r; x += 10) this.ctx.fillRect(x, this.y, 6, 2);
    this.y += 8;
  }

  paymentLine(order: Order, px: number) {
    if (order.cod > 0) this.row("COD", "Tk " + order.cod.toLocaleString("en-US"), px);
    else this.text("PAID", px, true, "center");
  }

  /** product name (normal) wraps on the left; "x1  700/=" (bold) on the right */
  items(items: Item[], px: number, limitY = Infinity) {
    if (!items.length) {
      this.text("-", px, false);
      return;
    }
    const gap = px >= 18 ? Math.round(px * 0.25) : 0;
    for (let idx = 0; idx < items.length; idx++) {
      const it = items[idx];
      const right = it.qty === null ? "" : `x${it.qty}` + (it.price ? `  ${it.price}/=` : "");
      const rw = right ? this.width(right, px, true) : 0;
      const lines = this.wrap(it.name, px, false, this.inner - (rw ? rw + 10 : 0));
      const h = lines.length * this.lh(px);
      if (this.draw && this.y + h > limitY) {
        // safety net: never overlap the fixed bottom section
        this.put(`+${items.length - idx} more item(s)`, this.m.l, px, true);
        this.y = limitY;
        return;
      }
      lines.forEach((l, i) => {
        this.put(l, this.m.l, px, false);
        if (i === 0 && right) this.put(right, this.m.r - rw, px, true);
        this.y += this.lh(px);
      });
      if (idx < items.length - 1) this.y += gap;
    }
  }
}

/** 1-bit packed rows, MSB first. `blackBit` = value used for a black dot. */
export function toMonoBytes(canvas: HTMLCanvasElement, blackBit: 0 | 1): { bytesPerRow: number; data: Uint8Array } {
  const { width, height } = canvas;
  const px = canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
  const bytesPerRow = Math.ceil(width / 8);
  const data = new Uint8Array(bytesPerRow * height).fill(blackBit ? 0x00 : 0xff);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const lum = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      if (lum < 140) {
        const bi = y * bytesPerRow + (x >> 3);
        const mask = 0x80 >> (x & 7);
        if (blackBit) data[bi] |= mask;
        else data[bi] &= ~mask;
      }
    }
  }
  return { bytesPerRow, data };
}
