// Shift the server's clock to FAKE_NOW (ISO) for simulation runs
const target = Date.parse(process.env.FAKE_NOW)
const offset = target - Date.now()
const RealDate = Date
class FakeDate extends RealDate {
  constructor(...a) { if (a.length === 0) super(RealDate.now() + offset); else super(...a) }
  static now() { return RealDate.now() + offset }
}
globalThis.Date = FakeDate
