// AND-00 (never merged): the page's own clock, beside the app's. For each arrow, what the browser
// itself says: when its handler began, how long it ran, when the next picture was on the screen
// (Event Timing), and what the long frames were made of (Long Animation Frames: 50 ms and more).
// It listens only when the app asks: part 1's figures were taken without it.
(() => {
  'use strict';
  let keys = [];
  let frames = [];
  const middle = (values) =>
    values.length === 0
      ? null
      : Math.round([...values].sort((a, b) => a - b)[Math.ceil(values.length / 2) - 1]);
  const observe = (type, options, take) => {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) return;
    new PerformanceObserver((list) => list.getEntries().forEach(take)).observe({
      type,
      ...options,
    });
  };

  window.SalonCosts = {
    watch: () => {
      keys = [];
      frames = [];
      observe('event', { durationThreshold: 16 }, (entry) => {
        if (entry.name === 'keydown') keys.push(entry);
      });
      observe('long-animation-frame', {}, (entry) => frames.push(entry));
      return 'watching';
    },

    /** The medians since the last time, in ms; null: the browser said nothing. */
    read: () => {
      const long = frames.filter((frame) => frame.styleAndLayoutStart > 0);
      const sum = (frame, field) =>
        frame.scripts.reduce((total, script) => total + script[field], 0);
      const said = {
        keys: keys.length,
        waited: middle(keys.map((key) => key.processingStart - key.startTime)),
        handled: middle(keys.map((key) => key.processingEnd - key.processingStart)),
        shown: middle(keys.map((key) => key.duration)),
        frames: long.length,
        script: middle(long.map((frame) => sum(frame, 'duration'))),
        forced: middle(long.map((frame) => sum(frame, 'forcedStyleAndLayoutDuration'))),
        painted: middle(
          long.map((frame) => frame.startTime + frame.duration - frame.styleAndLayoutStart),
        ),
      };
      keys = [];
      frames = [];
      return said;
    },
  };
})();
