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

  /** Scene 1: the bar loads inside out, 45s then 25s, and the total counts 45 → 185 lb. Pinned, scrubbed. */
  function bar(phone) {
    const scene = $('[data-scene="bar"]')
    const count = $('[data-count]', scene)
    const rig = $('.rig', scene)
    const p45 = $$('.p45', scene)
    const p25 = $$('.p25', scene)
    const collars = $$('.collar', scene)
    const total = { lb: 45 }
    const show = () => (count.textContent = String(Math.round(total.lb / 5) * 5))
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
      scrollTrigger: { trigger: scene, start: 'top top', end: phone ? '+=110%' : '+=170%', pin: true, scrub: 1, onRefresh: show },
    })

    // Swap the caption under the bar: old line out, then the new one in, never both at once.
    const caption = (from, to, at) =>
      tl
        .to(from, { opacity: 0, y: -8, duration: 0.35, ease: 'power2.in' }, at)
        .to(to, { opacity: 1, y: 0, duration: 0.6, ease: 'power3.out' }, at + 0.35)

    // One plate pair: slides along the sleeve, picks up speed, lands with a knock, the bar gives a little.
    // The total rolls up as the pair lands, since that is when the weight is on the bar.
    const load = (pair, labels, at, from, to, dip) => {
      tl.to(pair, { opacity: 1, duration: 0.6, ease: 'power1.out' }, at)
        .to(pair, { x: 0, duration: 2.2, ease: 'power3.in' }, at)
        .fromTo(total, { lb: from }, { lb: to, duration: 0.9, ease: 'power2.out', immediateRender: false }, at + 1.5)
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
    const next = $('[data-next]', scene)
    // The button names the next set: one more than the dots filled so far.
    const show = () => (next.textContent = String(1 + fills.filter((f) => gsap.getProperty(f, 'opacity') > 0.5).length))
    const tl = gsap.timeline({
      onUpdate: show,
      scrollTrigger: { trigger: scene, start: 'top top', end: phone ? '+=110%' : '+=150%', pin: true, scrub: 1, onRefresh: show },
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

  /** Scene 3: a blue 45 turns to face you, its rim becomes the rest ring, then the countdown runs. Scrubbed, not pinned. */
  function timer() {
    const scene = $('[data-scene="timer"]')
    const count = $('[data-count]', scene)
    const rest = { s: 120 }
    const show = () => {
      const s = Math.round(rest.s)
      count.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
    }
    gsap.set('.ring-arc', { strokeDashoffset: 1, opacity: 0 })
    gsap.set('.ring-track', { opacity: 0 })
    gsap.set('.timer-read', { opacity: 0, y: 12 })
    gsap.set('.timer-next', { opacity: 0, y: 12 })
    gsap.set('.plate-face', { svgOrigin: '120 120' })
    show()
    gsap
      .timeline({
        defaults: { ease: 'none' },
        onUpdate: show,
        scrollTrigger: { trigger: '.timer-figure', start: 'top 85%', end: 'center 38%', scrub: 1, onRefresh: show },
      })
      // Rolls in: 120 units of travel is 60° of turn on a 116-unit plate, so it rolls rather than slides.
      .fromTo('.plate-face', { x: -120, rotation: -60, opacity: 0 }, { x: 0, rotation: 0, opacity: 1, duration: 1.2, ease: 'power3.out' }, 0)
      .to('.plate-face', { opacity: 0, scale: 0.94, duration: 1, ease: 'power2.in' }, 1.5)
      .to('.ring-track', { opacity: 1, duration: 0.6 }, 1.7)
      // GSAP rounds px values by default; the ring's path is 1 unit long, so it must not. A round cap on an empty arc draws a dot, hence the fade.
      .to('.ring-arc', { opacity: 1, duration: 0.1 }, 1.4)
      .fromTo('.ring-arc', { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 1.4, ease: 'power2.inOut', immediateRender: false, autoRound: false }, 1.4)
      .to('.timer-read', { opacity: 1, y: 0, duration: 0.8, ease: 'power3.out' }, 2.4)
      .fromTo('.ring-arc', { strokeDashoffset: 0 }, { strokeDashoffset: -0.5, duration: 3, immediateRender: false, autoRound: false }, 3.2)
      .to(rest, { s: 60, duration: 3 }, 3.2)
      .to('.timer-next', { opacity: 1, y: 0, duration: 0.8, ease: 'power3.out' }, 5.4)
  }

  /** Scene 4: the lock closes over the log. Plays once (under a second) when it comes into view. */
  function lock() {
    const rows = $$('.lock-log li', lockScene)
    const panel = $('.lock-panel', lockScene)
    const icon = $('.lock-icon', lockScene)
    gsap.set(rows, { opacity: 1 })
    gsap.set(panel, { opacity: 0, y: 14, scale: 0.97 })
    gsap.set('.shackle', { y: -3.5 })
    // The log dims, the lock card rises over it, then the shackle snaps shut: the last move is the click.
    const tl = gsap
      .timeline({ paused: true, defaults: { ease: 'expo.out' }, onComplete: () => (lockScene.dataset.done = 'true') })
      .to(rows, { opacity: 0.3, duration: 0.3, stagger: 0.04, ease: 'power2.out' })
      .to(panel, { opacity: 1, y: 0, scale: 1, duration: 0.3 }, 0.1)
      .to('.shackle', { y: 0, duration: 0.14, ease: 'power3.in' }, 0.5)
      .to(icon, { scale: 0.9, duration: 0.07, ease: 'power2.out' }, 0.64)
      .to(icon, { scale: 1, duration: 0.26, ease: 'back.out(3)' }, 0.71)
    ScrollTrigger.create({ trigger: '.lock-stage', start: 'top 75%', once: true, onEnter: () => tl.play() })
    return () => delete lockScene.dataset.done
  }

  gsap.matchMedia().add(
    { motion: '(prefers-reduced-motion: no-preference)', still: '(prefers-reduced-motion: reduce)', phone: '(max-width: 767px)' },
    ({ conditions }) => {
      if (!conditions.motion) {
        lockScene.dataset.done = 'true'
        return
      }
      bar(conditions.phone)
      log(conditions.phone)
      timer()
      return lock()
    },
  )

  // Fonts change line heights; re-measure the pins once they are in.
  document.fonts?.ready.then(() => ScrollTrigger.refresh())
})()
