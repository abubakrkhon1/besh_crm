import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import {
  billingIssuer,
  dollars,
  groups,
  total,
  unitName,
  type BillingReport,
} from './data'

const date = (iso: string) =>
  !iso ? '-' : iso.slice(5, 7) + '/' + iso.slice(8, 10) + '/' + iso.slice(0, 4)
const safe = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, ' ')
const blue = rgb(0.23, 0.32, 0.57)

export async function invoicePdf(
  report: BillingReport,
  number: string,
  issued: string,
  due: string,
) {
  const pdf = await PDFDocument.create()
  const page = pdf.addPage([595.28, 841.89])
  const image = await pdf.embedPng(
    await readFile(
      path.join(
        process.cwd(),
        'src/lib/reports/billing/invoice-background.png',
      ),
    ),
  )
  page.drawImage(image, {
    x: 0,
    y: 0,
    width: page.getWidth(),
    height: page.getHeight(),
  })
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const scale = page.getWidth() / 602
  function write(
    value: string,
    x: number,
    y: number,
    width: number,
    size = 10,
    strong = false,
    align: 'left' | 'right' | 'center' = 'left',
  ) {
    const font = strong ? bold : regular
    const text = safe(value)
    const pt = Math.min(
      size * scale,
      (width * scale) / Math.max(1, font.widthOfTextAtSize(text, 1)),
    )
    const space = width * scale - font.widthOfTextAtSize(text, pt)
    page.drawText(text, {
      x:
        x * scale +
        (align === 'right' ? space : align === 'center' ? space / 2 : 0),
      y: page.getHeight() * (1 - y / 850),
      size: pt,
      font,
    })
  }
  const issuer = report.issuer ?? billingIssuer()
  // Replace the generic template heading with the issuer's letterhead.
  page.drawRectangle({
    x: 40,
    y: page.getHeight() - 68,
    width: 320,
    height: 35,
    color: rgb(1, 1, 1),
  })
  page.drawRectangle({
    x: 43,
    y: page.getHeight() - 63,
    width: 32,
    height: 2.5,
    color: blue,
  })
  write(issuer.name, 45, 56, 325, 21, true)

  if (issuer.address) write('Address: ' + issuer.address, 45, 97, 340)
  if (issuer.email) {
    write('E-mail: ' + issuer.email, 45, 112, 340)
    write(
      'If you have any questions about this invoice, please contact',
      60,
      520,
      480,
      9,
      false,
      'center',
    )
    write(issuer.name + ' · ' + issuer.email, 60, 532, 480, 9, false, 'center')
  }
  const values = [
    date(report.start),
    date(report.end),
    date(issued),
    number,
    report.customer.reference,
    date(due),
  ]
  values.forEach((v, i) =>
    write(v, 482, 96 + i * 14.7, 75, 10, false, 'center'),
  )
  write(report.customer.name, 45, 198, 380, 11, true)
  if (report.customer.address)
    write('Address: ' + report.customer.address, 45, 213, 480)
  if (report.customer.phone)
    write('Phone: ' + report.customer.phone, 45, 227, 360)
  if (report.customer.email)
    write('E-mail: ' + report.customer.email, 45, 241, 360)
  if (report.unit !== null) write(unitName(report.unit), 45, 256, 360, 10, true)
  const net = total(report.charges),
    savings = total(report.charges, 'savings')
  const amounts = [net + savings, savings, 0, 0, net, 0, 0, net]
  amounts.forEach((n, i) =>
    write(
      n ? dollars(n).replace('$', '') : '-',
      438,
      297 + i * 13.5,
      116,
      10,
      i === 4 || i === 7,
      'right',
    ),
  )
  page.drawRectangle({
    x: 38,
    y: page.getHeight() * (1 - 510 / 850),
    width: 520,
    height: 100,
    color: rgb(1, 1, 1),
  })
  const tint = rgb(0.94, 0.96, 0.99)
  page.drawRectangle({
    x: 42,
    y: page.getHeight() * (1 - 502 / 850),
    width: 511 * scale,
    height: 90 * scale,
    color: tint,
  })
  write(
    number === 'DRAFT' ? 'PREVIEW TOTAL' : 'INVOICE TOTAL',
    56,
    439,
    195,
    10,
    true,
  )
  write(dollars(net), 56, 477, 210, 28, true)
  write(
    report.unit === null ? 'Whole company' : unitName(report.unit),
    290,
    439,
    250,
    12,
    true,
    'right',
  )
  write(
    date(report.start) + ' - ' + date(report.end),
    285,
    458,
    255,
    10,
    false,
    'right',
  )
  write(
    due ? 'Due ' + date(due) : 'Draft for review',
    285,
    477,
    255,
    10,
    false,
    'right',
  )
  pdf.setTitle('Invoice ' + number)
  return pdf.save()
}

export async function servicesPdf(report: BillingReport) {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  let page = pdf.addPage([842, 595]),
    y = 553
  function text(
    value: string,
    x: number,
    width: number,
    size = 7,
    strong = false,
    white = false,
  ) {
    const face = strong ? bold : font
    const str = safe(value)
    page.drawText(str, {
      x,
      y,
      size: Math.min(size, width / Math.max(1, face.widthOfTextAtSize(str, 1))),
      font: face,
      color: white ? rgb(1, 1, 1) : rgb(0, 0, 0),
    })
  }
  function line(title: string) {
    text(title, 40, 750, 10, true)
    y -= 15
  }
  page.drawRectangle({
    x: 0,
    y: 488,
    width: 842,
    height: 107,
    color: rgb(0.09, 0.15, 0.27),
  })
  y = 560
  text('Fuel spending report', 40, 500, 21, true, true)
  text('PERIOD SPEND', 628, 166, 9, true, true)
  y -= 25
  text(report.customer.name, 40, 525, 13, true, true)
  text(dollars(total(report.charges)), 628, 175, 19, true, true)
  y -= 21
  text(
    date(report.start) +
    ' - ' +
    date(report.end) +
    '   |   ' +
    (report.unit === null ? 'Whole company' : unitName(report.unit)),
    40,
    680,
    10,
    false,
    true,
  )
  y = 462
  const headingToTableGap = 6
  const cellSize = 10
  const leading = 12
  const padding = 4
  const bottom = 36
  function table(
    title: string,
    headers: string[],
    widths: number[],
    rows: string[][],
  ) {
    function wrap(value: string, width: number, heading: boolean) {
      const face = heading ? bold : font
      const fits = (line: string) =>
        face.widthOfTextAtSize(line, cellSize) <= width
      const lines: string[] = []
      for (const paragraph of value.split('\n')) {
        let current = ''
        for (const word of safe(paragraph).trim().split(/\s+/)) {
          const next = current ? current + ' ' + word : word
          if (fits(next)) {
            current = next
            continue
          }
          if (current) lines.push(current)
          current = ''
          for (const char of word) {
            if (current && !fits(current + char)) {
              lines.push(current)
              current = ''
            }
            current += char
          }
        }
        lines.push(current)
      }
      return lines
    }
    const layout = (values: string[], heading: boolean) =>
      values.map((v, i) => wrap(v, widths[i] - 2 * padding, heading))
    const count = (cells: string[][]) =>
      Math.max(...cells.map((lines) => lines.length))
    const header = layout(headers, true)
    const headerHeight = count(header) * leading + 2 * padding
    function draw(
      cells: string[][],
      heading: boolean,
      shaded: boolean,
      start: number,
      lines: number,
    ) {
      const height = lines * leading + 2 * padding
      if (heading || shaded)
        page.drawRectangle({
          x: 40,
          y: y - height,
          width: 762,
          height,
          color: heading ? blue : rgb(0.95, 0.96, 0.98),
        })
      let x = 40
      cells.forEach((cell, i) => {
        cell.slice(start, start + lines).forEach((value, j) => {
          page.drawText(value, {
            x: x + padding,
            y: y - padding - cellSize - j * leading,
            size: cellSize,
            font: heading ? bold : font,
            color: heading ? rgb(1, 1, 1) : rgb(0, 0, 0),
          })
        })
        x += widths[i]
      })
      y -= height
    }
    function section(newPage: boolean) {
      if (newPage) {
        page = pdf.addPage([842, 595])
        y = 551
      }
      text(title, 40, 762, 14, true)
      y -= headingToTableGap
      draw(header, true, false, 0, count(header))
    }
    const minimumRow = leading + 2 * padding
    const firstRowHeight = rows.length
      ? count(layout(rows[0], false)) * leading + 2 * padding
      : 0
    section(
      y -
      headingToTableGap -
      headerHeight -
      Math.min(firstRowHeight, 551 - headingToTableGap - headerHeight - bottom) <
      bottom,
    )
    rows.forEach((row, index) => {
      const cells = layout(row, false)
      const lineCount = count(cells)
      if (
        y - bottom <
        Math.min(
          lineCount * leading + 2 * padding,
          551 - headingToTableGap - headerHeight - bottom,
        )
      )
        section(true)
      let offset = 0
      while (offset < lineCount) {
        if (y - bottom < minimumRow) section(true)
        const lines = Math.min(
          lineCount - offset,
          Math.floor((y - bottom - 2 * padding) / leading),
        )
        draw(cells, false, index % 2 === 0, offset, lines)
        offset += lines
      }
    })
    y -= 26
  }
  const grouped = groups(report.charges)
  const standard = [
    'ULSD',
    'DEFD',
    'CADV',
    'CDSL',
    'DSL1',
    'FUEL',
    'SCLE',
    'STAX',
    'ULSR',
  ]
  const standardProducts = new Set(standard)
  const itemCode = (i: BillingReport['charges'][number]['items'][number]) =>
    (i.productCode || i.fuelType || 'Other').toUpperCase()
  const used = new Set(report.charges.flatMap((c) => c.items.map(itemCode)))
  const products = standard.filter((p) => used.has(p))
  if (
    report.charges.some((c) =>
      c.items.some((i) => !standardProducts.has(itemCode(i))),
    )
  )
    products.push('Other')
  if (!products.length) products.push('Other')
  const productWidths = products.map(() => 248 / (2 * products.length))
  const summary = grouped.flatMap(([unit, charges]) => {
    const byCard = new Map<string, typeof charges>()
    for (const c of charges) {
      const key = JSON.stringify([c.driver, c.card])
      const rows = byCard.get(key) ?? []
      rows.push(c)
      byCard.set(key, rows)
    }
    const rows = [...byCard.values()].map((cardRows) => {
      const first = cardRows[0]
      const quantities = new Map<string, number>(),
        amounts = new Map<string, number>()
      for (const c of cardRows) {
        for (const item of c.items) {
          const rawCode = itemCode(item)
          const code = standardProducts.has(rawCode) ? rawCode : 'Other'
          quantities.set(code, (quantities.get(code) ?? 0) + item.quantity)
          amounts.set(
            code,
            (amounts.get(code) ?? 0) + Math.round(item.amount * 100),
          )
        }
      }
      return [
        first.driver,
        first.card ? '****' + first.card : '',
        unitName(unit),
        ...products.map((k) =>
          quantities.has(k) ? quantities.get(k)!.toFixed(2) : '-',
        ),
        ...products.map((k) =>
          amounts.has(k) ? dollars(amounts.get(k)! / 100) : '-',
        ),
        dollars(total(cardRows, 'savings')),
        dollars(total(cardRows, 'fees')),
        dollars(total(cardRows)),
      ]
    })
    if (rows.length > 1)
      rows.push([
        '',
        '',
        unitName(unit) + ' total',
        ...products.flatMap(() => ['', '']),
        dollars(total(charges, 'savings')),
        dollars(total(charges, 'fees')),
        dollars(total(charges)),
      ])
    return rows
  })
  if (products.length <= 3) {
    table(
      'Spending by unit and card',
      [
        'Driver',
        'Card',
        'Unit',
        ...products.map((p) => p + ' Qty'),
        ...products.map((p) => p + ' Amt'),
        'Discounts',
        'Fees',
        'Total',
      ],
      [150, 70, 85, ...productWidths, ...productWidths, 75, 56, 78],
      summary,
    )
  } else {
    // Keep each product legible even when the fleet purchases many fuel types.
    const breakdown = summary.flatMap((row) => {
      const values = products.flatMap((product, i) =>
        row[3 + i] !== '-' && row[3 + i] !== ''
          ? [[product, row[3 + i], row[3 + products.length + i]]]
          : [],
      )
      if (!values.length) values.push(['', '', ''])
      return values.map((v, i) => [
        ...(i === 0 ? row.slice(0, 3) : ['', '', '']),
        ...v,
        ...(i === 0 ? row.slice(-3) : ['', '', '']),
      ])
    })
    table(
      'Spending by unit and card',
      [
        'Driver',
        'Card',
        'Unit',
        'Product',
        'Quantity',
        'Amount',
        'Discounts',
        'Fees',
        'Total',
      ],
      [128, 65, 77, 75, 71, 92, 85, 65, 104],
      breakdown,
    )
  }
  const details = grouped.flatMap(([, charges]) =>
    charges.flatMap((c) => {
      const base = [
        c.driver,
        c.card ? '****' + c.card : '',
        unitName(c.unit),
        date(c.date),
        c.merchant ?? '',
        c.city ?? '',
        c.state ?? '',
      ]
      if (!c.items.length)
        return [
          [
            ...base,
            dollars(c.fees),
            '',
            '',
            '',
            '',
            String(c.gallons ?? ''),
            dollars(c.savings),
            dollars(c.amount),
            c.currency,
          ],
        ]
      return c.items.map((i, index) => [
        ...base,
        index === 0 ? dollars(c.fees) : '',
        i.productCode || i.fuelType || '',
        i.retailPricePerUnit?.toFixed(2) ?? '',
        i.pricePerUnit?.toFixed(2) ?? '',
        i.retailPricePerUnit != null && i.pricePerUnit != null
          ? (i.retailPricePerUnit - i.pricePerUnit).toFixed(2)
          : '',
        String(i.quantity),
        dollars(i.discountAmount),
        dollars(i.amount),
        c.currency,
      ])
    }),
  )
  table(
    'Transaction details',
    [
      'Driver / card',
      'Unit / date',
      'Location',
      'Item',
      'Fees',
      'Unit price',
      'Disc PPU',
      'Disc cost',
      'Qty',
      'Discount',
      'Amount',
    ],
    [104, 80, 123, 48, 47, 48, 49, 47, 53, 75, 88],
    details.map(
      ([
        driver,
        card,
        unit,
        day,
        merchant,
        city,
        state,
        fees,
        item,
        price,
        ppu,
        cost,
        qty,
        discount,
        amount,
        currency,
      ]) => [
          [driver, card].filter(Boolean).join('\n'),
          unit + '\n' + day,
          [merchant, [city, state].filter(Boolean).join(', ')]
            .filter(Boolean)
            .join('\n'),
          item,
          fees,
          price,
          ppu,
          cost,
          qty,
          discount,
          amount + ' ' + currency,
        ],
    ),
  )
  if (y < 70) {
    page = pdf.addPage([842, 595])
    y = 551
  }
  line('Total Discounts   ' + dollars(total(report.charges, 'savings')))
  line('Total Amount   ' + dollars(total(report.charges)))
  pdf.setTitle(report.customer.name + ' | Fuel spending report')
  const pages = pdf.getPages()
  pages.forEach((sheet, index) => {
    sheet.drawLine({
      start: { x: 40, y: 24 },
      end: { x: 802, y: 24 },
      thickness: 0.5,
      color: rgb(0.8, 0.83, 0.88),
    })
    sheet.drawText(
      'Fuel spending report  |  ' +
      date(report.start) +
      ' - ' +
      date(report.end),
      { x: 40, y: 12, size: 7, font, color: blue },
    )
    sheet.drawText(String(index + 1) + ' / ' + pages.length, {
      x: 765,
      y: 12,
      size: 7,
      font,
      color: blue,
    })
  })
  return pdf.save()
}
