# Phone layouts C (smart buttons) and D (landscape in 3D)

Date: 2026-12-15. Issue #40. Branch `phone-layouts`. The user approved building C and D; the detailed rules below are the designer's calls.
Scope: phones in the two-thumb layout only (`.kc-tillermode.kc-phone`, sail layouts), in 2D and 3D. Desktop, tablets, the button and joystick layouts, the RIB, physics, scoring and keyboard shortcuts do not change.

## C. Smart buttons in the rail
Only the actions that matter right now are shown. Each button keeps a FIXED slot: a hidden button leaves its gap (`visibility: hidden`, `pointer-events: none`, fade 200 ms, no fade under prefers-reduced-motion), so buttons never move under the thumb.

A pure function (no DOM, no Date, unit-testable in node) decides, `KOS.Input.smartRail(prev, s)`, with `s` = `{ t, twaDeg, tws, heelDeg, depth, boardDepth, boardIdx, spiUp, spiKind, hiking, hasSpi, hasHike, hasBoard }`, returning `{ spi, hike, board }` plus its own hysteresis state. Units: read what the code uses today, convert in the caller.
- **SPI / GEN:** shown while the sail is up (must always be able to take it down), or from |twa| >= 100 deg (sym) / 80 deg (asym); hidden again 12 deg below that.
- **HÆNG UD / rail:** shown while hiking, or from true wind >= 5 m/s or |heel| >= 8 deg; hidden again below 4 m/s AND below 5 deg.
- **SVÆRD:** shown when the board is not fully down, or the water is shallow (depth < board-down draught + 0.8 m), or |twa| >= 120 deg; hidden again with a margin of 0.4 m / 12 deg.
- **Every other rail button** (race penalty turn, call, shoot, horn ...) is always shown. Only `done` moves, see below.
- A shown button stays at least 4 s. A button never hides while a finger is on it.
- **Teaching wins:** when a lesson, the coach or the intro points at a button (`ctrl` highlight / pulse API in input.js), or a school step needs it, it is shown for as long as it is highlighted and 4 s after. In `school` lessons that teach hiking, spinnaker or centreboard the relevant button is always shown.
- Missing data (no wind, no depth) means SHOW.
- Evaluated at most 4 times a second, no layout reads, no allocation in the steady state.

**✓ (`done` in free sail)** leaves the rail on phones and becomes a row in the ••• menu (same label as today, `sail.btn.done`, DA and EN). It does exactly what the button does. Elsewhere it stays a button. The goals chip must still make it findable: when all goals are met, ✓ comes back as a rail button (it matters right now).

## D. Landscape phone in 3D (and 2D, same CSS)
Left thumb steers, right thumb sails, the boat is in the middle. Today's landscape is close; change this:
- **Left:** the tiller pill bottom-left (unchanged). The sail-trim dial moves from the bottom centre to directly right of the tiller pill, vertically centred on it, so the bottom centre is free.
- **Right:** the sheet column at the right edge (and FOK beside it, as now). The rail becomes ONE vertical column immediately left of the sheet (left of FOK when there is one), bottom-aligned, HÆNG UD nearest the thumb, then SPI, then SVÆRD and the extras, same fixed slots and the smart rules of C. If the height does not fit (a 360 px high screen), it wraps into a second column to the left, never under the HUD. Nothing floats in the top-right corner except what the mode puts there (race standings, nav chart).
- **Top:** ••• and the goals chip left, the HUD centred; the compass ribbon stays right under the HUD (it fits in landscape).
- **Boat in the middle:** nothing of ours covers the box from 36 % to 64 % of the width and 25 % to 90 % of the height, apart from the coach bubble and countdowns. The chase camera keeps the boat centred in it.
- The minimap (Kort) on landscape phones sits above the tiller pill at the left edge and clears the goals chip.

## Coach bubble and the STOP label
In 3D on a phone the coach bubble can cover the "STOP" pill above the ring (school lesson 1, step 'stop'), see view3d-shots/zones-phone.jpg. Wanted: while a zone label is on screen, the bubble never overlaps it. Preferred: the label pill fades/moves (drawn lower, at the ring's near rim) rather than moving the bubble around. Simple and stable beats clever.

## Tests
- node unit tests for `smartRail`: each threshold on / off, hysteresis, the 4 s minimum, missing data, spi up always shown.
- `tools/test-view3d-phone.js`: no overlapping control boxes at 360x740, 412x915, 430x932, 740x360, 844x390, 915x412 in 2D and 3D for opti, 29er, j70; hidden buttons keep their slot and are not tappable; a real tap on a shown button works in landscape too; ✓ row in the menu ends free sail; ✓ returns when all goals are met; the free middle box in landscape; STOP label not covered.
- Suites green: view3dphone, mobile, i18n, precache, core, back.
- Shots with `tools/view3d-phone-shots.js`, including landscape 29er in 3D at 915x412 and 740x360.
