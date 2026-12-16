/* C' Lifts landing: the scroll scenes (GSAP + ScrollTrigger, self-hosted in /vendor/).
   The HTML already shows every scene finished. This file only rewinds them and plays them back on scroll,
   so without it, or with reduced motion, the page is complete. Transform and opacity only. */
;(() => {
  const { gsap, ScrollTrigger } = window
  if (!gsap || !ScrollTrigger) return
  gsap.registerPlugin(ScrollTrigger)
  document.documentElement.classList.add('js-motion')

  const $ = (sel, root = document) => root.querySelector(sel)
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)]
  const lockScene = $('[data-scene="lock"]')
  // Writes a counter's text only when it changes, so a scrubbed frame with the same number touches nothing.
  const writer = (el) => {
    let last = el.textContent
    return (text) => text !== last && (el.textContent = last = text)
  }
  const barCount = $('[data-scene="bar"] [data-count]')
  const restCount = $('[data-scene="timer"] [data-count]')
  const nextSet = $('[data-scene="log"] [data-next]')
  // The finished numbers, as the HTML has them; restored whenever the scenes stop playing.
  const FINAL = [
    [barCount, barCount.textContent],
    [restCount, restCount.textContent],
    [nextSet, nextSet.textContent],
  ]
  const finish = () => FINAL.forEach(([el, text]) => (el.textContent = text))

  /** Scene 1: the bar loads inside out, 45s then 25s, and the total counts 45 → 185 lb. Pinned, scrubbed. */
  function bar(phone) {
    const scene = $('[data-scene="bar"]')
    const write = writer(barCount)
    const rig = $('.rig', scene)
    const p45 = $$('.p45', scene)
    const p25 = $$('.p25', scene)
    const collars = $$('.collar', scene)
    const total = { lb: 45 }
    const show = () => write(String(Math.round(total.lb / 5) * 5))
    // Left pieces come in from the left, right pieces from the right (SVG user units).
    const out = (d) => (i, el) => (el.classList.contains('l') ? -d : d)

    // Each plate starts just past the end of its sleeve (x of its inner face to the bar's end, about 0 units).
    gsap.set(p45, { x: out(78), opacity: 0 })
    gsap.set(p25, { x: out(62), opacity: 0 })
    gsap.set(collars, { x: out(30), opacity: 0 })
    gsap.set('.bar-labels text', { opacity: 0 })
    gsap.set('.cap-45, .cap-full', { opacity: 0, y: 8 })
    show()

    // The number is written from the timeline, not from each tween: a refresh can rewind tweens without their callbacks.
    const tl = gsap.timeline({
      defaults: { ease: 'none' },
      onUpdate: show,
      scrollTrigger: { trigger: scene, start: 'top top', end: phone ? '+=110%' : '+=170%', pin: true, anticipatePin: 1, scrub: 1, onRefresh: show },
    })

    // Swap the caption under the bar: old line out, then the new one in, never both at once.
    const caption = (from, to, at) =>
      tl
        .to(from, { opacity: 0, y: -8, duration: 0.35, ease: 'power2.in' }, at)
        .to(to, { opacity: 1, y: 0, duration: 0.6, ease: 'power3.out' }, at + 0.35)

    // One plate pair: slides along the sleeve, picks up speed, lands with a knock, the bar gives a little.
    // The weight lands, then registers: the total rolls just after the knock.
    const load = (pair, labels, at, from, to, dip) => {
      tl.to(pair, { opacity: 1, duration: 0.6, ease: 'power1.out' }, at)
        .to(pair, { x: 0, duration: 2.2, ease: 'power3.in' }, at)
        .fromTo(total, { lb: from }, { lb: to, duration: 0.7, ease: 'power2.out', immediateRender: false }, at + 2.4)
        .to(pair, { x: out(1.6), duration: 0.3, ease: 'power2.out' }, at + 2.2)
        .to(pair, { x: 0, duration: 0.6, ease: 'power2.inOut' }, at + 2.5)
        .to(rig, { y: dip, duration: 0.3, ease: 'power2.out' }, at + 2.2)
        .to(rig, { y: 0, duration: 1, ease: 'elastic.out(1, 0.5)' }, at + 2.5)
        .to(labels, { opacity: 1, duration: 0.6 }, at + 2.3)
    }
    load(p45, '.lab45', 0.3, 45, 135, 1.6)
    caption('.cap-empty', '.cap-45', 2.5)
    load(p25, '.lab25', 3.8, 135, 185, 1)
    caption('.cap-45', '.cap-full', 6)

    tl.to(collars, { x: 0, opacity: 1, duration: 1, ease: 'power3.out' }, 6.6)
      .to({}, { duration: 1.2 }) // hold the finished bar before the pin lets go
  }

  /** Scene 2: set 1 is swiped to log, set 2 is logged with the button; each dot fills. Pinned, scrubbed. */
  function log(phone) {
    const scene = $('[data-scene="log"]')
    const rows = $$('[data-set].is-done', scene)
    const fills = rows.map((row) => $('.dot-fill', row))
    const btn = $('.log-btn', scene)
    const write = writer(nextSet)
    // The button names the next set: one more than the dots filled so far.
    const show = () => write(String(1 + fills.filter((f) => gsap.getProperty(f, 'opacity') > 0.5).length))
    const tl = gsap.timeline({
      onUpdate: show,
      scrollTrigger: { trigger: scene, start: 'top top', end: phone ? '+=110%' : '+=150%', pin: true, anticipatePin: 1, scrub: 1, onRefresh: show },
    })
    tl.to({}, { duration: 0.4 })
    rows.forEach((row, i) => {
      const card = $('.set-card', row)
      const track = $('.set-track', row)
      gsap.set(fills[i], { scale: 0.7, opacity: 0 })
      gsap.set($('.v-done', row), { opacity: 0 })
      gsap.set(track, { opacity: 0 })
      if (i === 0) {
        // Set 1 is swiped, the way the app logs a set from the row.
        tl.to(card, { x: '6.2em', duration: 1, ease: 'power2.out' })
          .to(track, { opacity: 1, duration: 0.6, ease: 'none' }, '<')
          .to(card, { x: 0, duration: 0.6, ease: 'power3.out' })
          .to(track, { opacity: 0, duration: 0.4, ease: 'none' }, '<')
      } else {
        // Set 2 with the Log set button: the same press as the app, scale 0.97.
        tl.to(btn, { scale: 0.97, duration: 0.25, ease: 'power2.out' }).to(btn, { scale: 1, duration: 0.4, ease: 'power2.out' })
      }
      // The app's set-pop: scale 0.7 → 1 on cubic-bezier(0.34, 1.56, 0.64, 1).
      tl.to(fills[i], { scale: 1, opacity: 1, duration: 0.5, ease: 'back.out(2.2)' }, '<0.15')
        .to($('.v-plan', row), { opacity: 0, duration: 0.25, ease: 'none' }, '<')
        .to($('.v-done', row), { opacity: 1, duration: 0.35, ease: 'none' }, '<0.1')
        .to({}, { duration: 0.8 })
    })
  }

  /** Scene 3: a blue 45 rolls in, shrinks onto the end of the rest bar and rolls the app's emerald bar out behind it;
   *  then the countdown runs and the bar drains. Scrubbed, not pinned. */
  function timer(phone) {
    const scene = $('[data-scene="timer"]')
    const write = writer(restCount)
    const well = $('.rest-well', scene)
    const plate = $('.roll-plate', scene)
    const readout = $$('.rest-label, .rest-count', scene)
    const keys = $$('.rest-key', scene)
    const rest = { s: 120 }
    const show = () => {
      const s = Math.round(rest.s)
      write(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`)
    }
    // A rolling plate turns by distance / radius: full size as it rolls in, a quarter of that on the bar.
    const DEG = 180 / Math.PI
    const R_BIG = parseFloat(getComputedStyle(plate).width) / 2
    const SMALL = 0.25
    const IN = 300
    gsap.set('.rest-fill', { scaleX: 0 })
    gsap.set(plate, { x: -IN, rotation: (-IN / R_BIG) * DEG, opacity: 0 })
    gsap.set([...readout, ...keys, '.rest-next'], { opacity: 0, y: 8 })
    show()
    gsap
      .timeline({
        defaults: { ease: 'none' },
        onUpdate: show,
        scrollTrigger: {
          trigger: '.timer-figure',
          start: phone ? 'top 70%' : 'top 80%',
          end: 'center 35%',
          scrub: 1,
          invalidateOnRefresh: true,
          onRefresh: show,
        },
      })
      .to(plate, { opacity: 1, duration: 0.4 }, 0)
      .to(plate, { x: 0, rotation: 0, duration: 1.4, ease: 'power3.out' }, 0)
      .to(plate, { scale: SMALL, duration: 0.6, ease: 'power2.inOut' }, 1.5)
      // The rim unrolls: plate and bar move together, linear, so the bar is exactly what the plate has rolled out.
      .to(plate, { x: () => well.offsetWidth, rotation: () => (well.offsetWidth / (R_BIG * SMALL)) * DEG, duration: 1.4 }, 2.1)
      .to('.rest-fill', { scaleX: 1, duration: 1.4 }, 2.1)
      .to(plate, { opacity: 0, scale: SMALL * 0.7, duration: 0.3, ease: 'power2.in' }, 3.4)
      .to(readout, { opacity: 1, y: 0, duration: 0.6, stagger: 0.1, ease: 'power3.out' }, 2.2)
      .to(keys, { opacity: 1, y: 0, duration: 0.5, stagger: 0.08, ease: 'power3.out' }, 2.5)
      .to('.rest-fill', { scaleX: 0.5, duration: 3 }, 3.9)
      .to(rest, { s: 60, duration: 3 }, 3.9)
      .to('.rest-next', { opacity: 1, y: 0, duration: 0.6, ease: 'power3.out' }, 6.2)
  }

  /** Scene 4: the lock closes over the log like the app's lock screen. Plays once (under a second) when it comes into view. */
  function lock() {
    const panel = $('.lock-panel', lockScene)
    const icon = $('.lock-icon', lockScene)
    gsap.set(panel, { yPercent: 100 })
    gsap.set('.shackle', { y: -3.5 })
    // The cover slides up over the whole log, then the shackle snaps shut: the last move is the click.
    const tl = gsap
      .timeline({ paused: true, onComplete: () => (lockScene.dataset.done = 'true') })
      .to(panel, { yPercent: 0, duration: 0.3, ease: 'expo.out' })
      .to('.shackle', { y: 0, duration: 0.14, ease: 'power3.in' }, 0.36)
      .to(icon, { scale: 0.9, duration: 0.07, ease: 'power2.out' }, 0.5)
      .to(icon, { scale: 1, duration: 0.26, ease: 'back.out(3)' }, 0.57)
    // once: a jump past the stage (the header's "Who built it" link) still fires onEnter and plays it.
    ScrollTrigger.create({ trigger: '.lock-stage', start: 'top 75%', once: true, onEnter: () => tl.play() })
    return () => delete lockScene.dataset.done
  }

  gsap.matchMedia().add(
    { motion: '(prefers-reduced-motion: no-preference)', still: '(prefers-reduced-motion: reduce)', phone: '(max-width: 767px)' },
    ({ conditions }) => {
      if (!conditions.motion) {
        finish()
        lockScene.dataset.done = 'true'
        return
      }
      bar(conditions.phone)
      log(conditions.phone)
      timer(conditions.phone)
      const undoLock = lock()
      return () => {
        undoLock()
        finish()
      }
    },
  )

  // Fonts change line heights; re-measure the pins once they are in.
  document.fonts?.ready.then(() => ScrollTrigger.refresh())
})()
