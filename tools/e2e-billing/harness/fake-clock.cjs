'use strict';

/**
 * Deterministic clock controller for E2E billing tests.
 * Controls Date, Date.now(), local date formatting, and Firestore serverTimestamp().
 */
class FakeClock {
  constructor(initialTime = '2026-11-15T12:00:00.000Z') {
    this._OriginalDate = Date;
    this._currentMs = this._parseTime(initialTime);
  }

  _parseTime(input) {
    if (typeof input === 'number' && Number.isFinite(input)) {
      return Math.floor(input);
    }
    if (input instanceof this._OriginalDate) {
      return input.getTime();
    }
    if (typeof input === 'string') {
      const parsed = this._OriginalDate.parse(input);
      if (Number.isFinite(parsed)) return parsed;
    }
    throw new Error(`Invalid FakeClock time: ${String(input)}`);
  }

  now() {
    return this._currentMs;
  }

  toDate() {
    return new this._OriginalDate(this._currentMs);
  }

  toISOString() {
    return new this._OriginalDate(this._currentMs).toISOString();
  }

  localDate() {
    const d = new this._OriginalDate(this._currentMs);
    const offset = d.getTimezoneOffset() * 60000;
    return new this._OriginalDate(d.getTime() - offset).toISOString().slice(0, 10);
  }

  setTime(input) {
    this._currentMs = this._parseTime(input);
    return this._currentMs;
  }

  advanceMs(ms) {
    const delta = Number(ms);
    if (!Number.isFinite(delta)) {
      throw new Error(`Invalid advanceMs delta: ${String(ms)}`);
    }
    this._currentMs += delta;
    return this._currentMs;
  }

  advanceDays(days) {
    const deltaDays = Number(days);
    if (!Number.isFinite(deltaDays)) {
      throw new Error(`Invalid advanceDays delta: ${String(days)}`);
    }
    return this.advanceMs(deltaDays * 86400000);
  }

  createWindowDateConstructor(BaseDate = this._OriginalDate) {
    const clock = this;
    function FakeDate(...args) {
      if (!(this instanceof FakeDate)) {
        return new BaseDate(clock.now()).toString();
      }
      if (args.length === 0) {
        return new BaseDate(clock.now());
      }
      if (args.length === 1) {
        return new BaseDate(args[0]);
      }
      return new BaseDate(...args);
    }
    FakeDate.prototype = BaseDate.prototype;
    FakeDate.now = function () {
      return clock.now();
    };
    FakeDate.UTC = BaseDate.UTC.bind(BaseDate);
    FakeDate.parse = BaseDate.parse.bind(BaseDate);
    return FakeDate;
  }
}

module.exports = {
  FakeClock
};
