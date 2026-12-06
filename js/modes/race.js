// KØS SEJL — js/modes/race.js
// The 'race' mode: Kapsejlads. Hub area 'race' (Kapsejladsbanen) out in the Øresund ('sound' venue), the Opti club
// championship in Svanemøllebugten ('bay').
//
// What happens in a race:
//   prestart  committee boat (starboard end) + pin (port end), a shortened 5-4-1-0 sequence with class flag, P flag
//             and horns (KOS.Audio), countdown in the HUD flag panel, line bias (favoured end), fast-forward button.
//   gun       OCS check (X flag + horn, the boat must dip back below the line), "perfect start" bonus.
//   race      windward-leeward ('wl') or triangle ('tri') course, 1–2 laps, laylines toggle, 3–11 AI boats of the same
//             class (KOS.AI with varied skill), live positions, legs, gust patches & wind shifts (rummer/skralder),
//             mark rounding by winding number (string rule → correct side), 3-length zone, KOS.Rules.monitor fouls →
//             360° penalty turns (easy assist only warns) explained by the coach.
//   finish    finish horn per boat, live finish board, results table (times, points, stars by place) on the results
//             screen, low-point series score per championship (KOS.Storage).
//
// Activity params: series, race (1-based), races, venue ('sound'|'bay'), course ('wl'|'tri'), laps, fleet (AI boats),
//   windDeg, windKn, gust, shift, bias (deg, + = pin end favoured), targetS (wanted race length, s), seed, skill [lo, hi].
(function (root) {
  const KOS = (root.KOS = root.KOS || {});
  const U = KOS.U;
  const t = (k, v) => KOS.t(k, v);
  const lt = (a, n, v) => { try { if (KOS.Track) KOS.Track.event('Live', a, n, v); } catch (e) { /* analytics never breaks the game */ } };
  const TAU = Math.PI * 2;

  // ======================================================================== 1. strings
  KOS.I18n.add('da', {
    race: {
      hud: { leg: 'Ben', toStart: 'Til start', fleet: 'Feltet', you: 'Dig', finished: 'I mål', lap: 'Omgang {n}/{of}', shift: 'Vindskift', lift: 'rummer', header: 'skralder' },
      leg: { start: 'Start', beat: 'Kryds', reach: 'Slør', run: 'Læns', finish: 'Mål', done: 'I mål' },
      seq: { warn: '60 s', prep: '48 s', one: '12 s', go: 'Start', short: 'Startproceduren er kortet ned: 5-4-1-0 tager et minut' },
      flag: { cls: 'Klasseflag', P: 'P-flag', X: 'X-flag' },
      btn: { ff: 'Spol frem', layl: 'Laylines', next: 'Videre' },
      intro: 'Kapsejlads! Vær lige bag startlinjen, når startskuddet lyder.',
      introBay: 'Vær lige bag startlinjen, når hornet lyder. Så op til mærke 1!',
      card: { kicker: 'Kapsejlads', title: 'Klar til start?', goal: 'Sejl hen til startlinjen, og kryds den lige efter, at hornet lyder. Så går det rundt om mærkerne og i mål.', skip: 'Gider du ikke vente? Tryk på » for at spole frem.', go: 'Sejl!' },
      keys: 'Tastatur: ←/→ styr · ↑/↓ skøde · L laylines · T strafrunde',
      sig: {
        warn: 'Varselssignal! Klasseflaget går op. Rigtig start er 5-4-1-0 minutter – her kører vi 5 gange hurtigere.',
        warnLive: 'Varselssignal! Klasseflaget går op. Nu er det alvor – gør dig klar til startlinjen.',
        prep: 'Forberedelsessignal! P-flaget går op. Nu gælder kapsejladsreglerne.',
        one: 'Ét minut! P-flaget går ned. Gør dig klar til at sejle mod linjen.',
        go: 'START! Sejl, sejl, sejl!',
        ocs: 'X-flaget er oppe – du var over linjen for tidligt! Vend om og sejl tilbage under linjen, og start igen.',
        ocsOk: 'Fint! Nu er du under linjen igen – kryds den og kom af sted.',
        ocsOthers: 'X-flag: nogle både var over linjen for tidligt og skal tilbage.',
      },
      tip: {
        bias: 'Linjen er skæv: {end} ligger tættest på vinden. Start i den ende, så er du foran fra start!',
        biasPin: 'pinden', biasBoat: 'dommerbåden',
        ff: 'Tryk "Spol frem" hvis du vil springe ventetiden over.',
        laylines: 'De stiplede linjer er laylines. Når du rammer en af dem, kan du slå og lige netop nå mærket.',
        gust: 'Pust på vej! Den mørke krusning på vandet giver mere fart – sejl hen i den.',
        lift: 'Vinden rummer – du kan styre højere op. Bliv på denne halse!',
        header: 'Vinden skralder – du må falde af. Når det skralder, så slå!',
        wrongSide: 'Hov – mærket skal rundes om bagbord (mærket på din venstre side). Sejl tilbage og rund det rigtigt.',
        zone: 'Den stiplede cirkel er zonen på 3 bådlængder. Den inderste båd i zonen har ret til mærkeplads.',
        lastLeg: 'Sidste ben – nu gælder det! Sejl i mål mellem dommerbåden og pinden (blå flag) – følg pilene.',
        finishWrong: 'Forkert vej over linjen! Sejl ud på den anden side og kryds den igen – følg pilene.',
        penLeft: 'Du skylder stadig en strafrunde. Tag den nu – ellers får du tidsstraf i mål.',
        irons: 'Du står i vindøjet! Læg roret til den ene side, så falder båden af.',
        heel: 'Båden krænger meget – hæng ud!',
        rail: 'Ud på kanten! Når det blæser op, skal mandskabet sidde på rælingen – så krænger båden mindre og sejler hurtigere.',
        finishLine: 'Mållinjen er mellem dommerbåden og pinden.',
        capsize: 'Kæntret! Op igen – kapsejladsen er ikke slut!',
        missLine: 'Du er ikke startet endnu! Sejl tilbage og kryds startlinjen MELLEM dommerbåden og pinden.',
        lostAway: 'Mærket er derovre – drej mod pilen!',
        lostFar: 'Du er langt væk fra banen. Følg pilen tilbage mod mærket!',
        lostIrons: 'Du står stille i vindøjet. Læg roret over, så falder båden af – og sejl så mod pilen!',
        lostStart: 'Løbet er startet, og du har ikke krydset startlinjen. Sejl derhen – følg pilen!',
      },
      pen: {
        title360: 'Strafrunde 360°', warn: 'Advarsel',
        do360: 'Sejl én hel runde rundt (360°) – tryk STRAFRUNDE, så hjælper jeg.',
        easy: 'På Let-niveau slipper du for strafrunden – men husk reglen næste gang!',
        done: 'Strafrunde klaret!',
        progress: 'Strafrunde',
        right: 'Du havde ret! {offender} skulle have holdt af vejen og tager en strafrunde.',
        rightTitle: 'Du havde ret',
        told: 'Du skulle have holdt af vejen for {other} – {rule}.',
        timePen: '+{n} sek. straf for strafrunder, du ikke tog.',
        ai: 'Strafrunde!',
      },
      rule: { R31: 'Rør ikke mærket', R31text: 'Du rørte mærket! Mærker må ikke røres under kapsejlads.' },
      fx: {
        perfect: 'Perfekt start!', good: 'God start!', mark: 'Mærke {n}!', place: '{n}. plads', up: '+{n} plads!',
        gust: 'Pust!', lift: 'Rummer!', header: 'Skralder!', tack: 'Vending!', gybe: 'Bomning!', ocs: 'X – for tidligt!',
        finish: 'I MÅL!', win: 'SEJR!', plane: 'Planing!',
      },
      res: {
        title1: 'Du vandt sejladsen!', title2: '2. plads – flot!', title3: '3. plads – på podiet!', titleN: '{place}. plads!',
        msg: 'Du kom i mål som nr. {place} af {of} på {time}.',
        dnf: 'Du nåede ikke i mål denne gang. Prøv igen – du kan godt!',
        dnfTitle: 'Ikke i mål',
        table: 'Resultatliste', pos: 'Nr.', boat: 'Båd', time: 'Tid', pts: 'Point', still: 'sejler', est: '≈',
        series: 'Serien: {pts} point efter {n} af {of} sejladser',
      },
      fin: { you: 'Du kom i mål som nr. {place} på {time}!', wait1: 'Venter på 1 sejler…', waitN: 'Venter på {n} sejlere…', allIn: 'Alle er i mål.', sail: 'Ben {leg}/{of} · {m} m til mål', start: 'Ved starten', more: 'Rul for flere' },
      stat: { points: 'Point (lavpoint)', series: 'Seriepoint', start: 'Start', ocs: 'Tyvstart (X)', fouls: 'Regelbrud', top: 'Topfart (knob)' },
      startQ: { perfect: 'Perfekt', good: 'God', late: 'Sen', ocs: 'Over for tidligt' },
    },
  });
  KOS.I18n.add('en', {
    race: {
      hud: { leg: 'Leg', toStart: 'To start', fleet: 'Fleet', you: 'You', finished: 'Finished', lap: 'Lap {n}/{of}', shift: 'Wind shift', lift: 'lift', header: 'header' },
      leg: { start: 'Start', beat: 'Beat', reach: 'Reach', run: 'Run', finish: 'Finish', done: 'Finished' },
      seq: { warn: '60 s', prep: '48 s', one: '12 s', go: 'Start', short: 'The start sequence is shortened: 5-4-1-0 takes one minute' },
      flag: { cls: 'Class flag', P: 'P flag', X: 'X flag' },
      btn: { ff: 'Fast forward', layl: 'Laylines', next: 'Continue' },
      intro: 'Race time! Be right behind the start line when the gun goes.',
      introBay: 'Be right behind the start line when the horn goes. Then up to mark 1!',
      card: { kicker: 'Race', title: 'Ready to start?', goal: 'Sail up to the start line and cross it just after the horn. Then round the marks and finish.', skip: 'Do not want to wait? Tap » to fast-forward.', go: 'Sail!' },
      keys: 'Keyboard: ←/→ steer · ↑/↓ sheet · L laylines · T penalty turn',
      sig: {
        warn: 'Warning signal! The class flag goes up. A real start is 5-4-1-0 minutes – here we run it 5 times faster.',
        warnLive: 'Warning signal! The class flag goes up. This is the real thing – get ready for the start line.',
        prep: 'Preparatory signal! The P flag goes up. The racing rules apply now.',
        one: 'One minute! The P flag comes down. Get ready to sail for the line.',
        go: 'START! Go, go, go!',
        ocs: 'The X flag is up – you were over the line too early! Turn back below the line and start again.',
        ocsOk: 'Good! You are below the line again – cross it and go.',
        ocsOthers: 'X flag: some boats were over early and must go back.',
      },
      tip: {
        bias: 'The line is skewed: the {end} end is closer to the wind. Start there and you are ahead from the gun!',
        biasPin: 'pin', biasBoat: 'committee boat',
        ff: 'Tap "Fast forward" to skip the waiting.',
        laylines: 'The dashed lines are laylines. When you hit one, tack and you will just make the mark.',
        gust: 'Gust coming! The dark ripples on the water mean more speed – sail into them.',
        lift: 'The wind is lifting you – you can point higher. Stay on this tack!',
        header: 'The wind is heading you – you have to bear away. When headed, tack!',
        wrongSide: 'Oops – leave the mark to port (mark on your left). Go back and round it properly.',
        zone: 'The dashed circle is the 3-length zone. The inside boat in the zone gets mark-room.',
        lastLeg: 'Last leg – this is it! Sail home between the committee boat and the pin (blue flags) – follow the arrows.',
        finishWrong: 'Wrong way over the line! Sail out to the other side and cross again – follow the arrows.',
        penLeft: 'You still owe a penalty turn. Do it now – or you get a time penalty at the finish.',
        irons: 'You are in irons! Push the tiller to one side and the bow falls off.',
        heel: 'The boat is heeling a lot – hike out!',
        rail: 'Hike out! When the breeze builds, the crew sits on the rail – the boat heels less and sails faster.',
        finishLine: 'The finish line is between the committee boat and the pin.',
        capsize: 'Capsized! Back up – the race is not over!',
        missLine: 'You have not started yet! Go back and cross the start line BETWEEN the committee boat and the pin.',
        lostAway: 'The mark is over there – turn towards the arrow!',
        lostFar: 'You are far from the course. Follow the arrow back to the mark!',
        lostIrons: 'You are stuck head to wind. Push the tiller over so the boat bears away – then follow the arrow!',
        lostStart: 'The race has started and you have not crossed the start line. Sail there – follow the arrow!',
      },
      pen: {
        title360: 'Penalty turn 360°', warn: 'Warning',
        do360: 'Sail one full circle (360°) – tap PENALTY TURN and I will help.',
        easy: 'On Easy you skip the penalty turn – but remember the rule next time!',
        done: 'Penalty turn done!',
        progress: 'Penalty turn',
        right: 'You had right of way! {offender} should have kept clear and is doing a penalty turn.',
        rightTitle: 'Your right of way',
        told: 'You had to keep clear of {other} – {rule}.',
        timePen: '+{n} s penalty for turns you did not take.',
        ai: 'Penalty turn!',
      },
      rule: { R31: 'Don\'t touch the mark', R31text: 'You touched the mark! Marks must not be touched while racing.' },
      fx: {
        perfect: 'Perfect start!', good: 'Good start!', mark: 'Mark {n}!', place: '{n}. place', up: '+{n} place!',
        gust: 'Gust!', lift: 'Lift!', header: 'Header!', tack: 'Tack!', gybe: 'Gybe!', ocs: 'X – too early!',
        finish: 'FINISHED!', win: 'VICTORY!', plane: 'Planing!',
      },
      res: {
        title1: 'You won the race!', title2: '2nd place – great!', title3: '3rd place – on the podium!', titleN: 'Place {place}!',
        msg: 'You finished {place} of {of} in {time}.',
        dnf: 'You did not finish this time. Try again – you can do it!',
        dnfTitle: 'Did not finish',
        table: 'Results', pos: 'Pos', boat: 'Boat', time: 'Time', pts: 'Pts', still: 'racing', est: '≈',
        series: 'Series: {pts} points after {n} of {of} races',
      },
      fin: { you: 'Place {place}! You finished in {time}.', wait1: 'Waiting for 1 sailor…', waitN: 'Waiting for {n} sailors…', allIn: 'Everybody is in.', sail: 'Leg {leg}/{of} · {m} m to go', start: 'At the start', more: 'Scroll for more' },
      stat: { points: 'Points (low point)', series: 'Series points', start: 'Start', ocs: 'Over early (X)', fouls: 'Fouls', top: 'Top speed (kn)' },
      startQ: { perfect: 'Perfect', good: 'Good', late: 'Late', ocs: 'Over early' },
    },
  });

  // ======================================================================== 2. activities (championship ladder)
  const BOAT_STARS = (KOS.App && KOS.App.BOAT_STARS) || { opti: 0, tera: 6, feva: 15, zest: 0, ilca: 40, '29er': 55, hboat: 70, j70: 90 };
  // per class: championship name, venue, and a list of races [fleet, windKn, course, laps, gust, shift, bias, targetS]
  const SERIES = [
    { cls: 'opti', venue: 'bay', name: { da: 'Klubmesterskab', en: 'Club Championship' }, wind: 230, races: [
      [3, 6, 'wl', 1, 0.35, 0.2, 0, 140], [5, 7, 'tri', 1, 0.45, 0.3, 6, 170], [7, 8, 'wl', 2, 0.5, 0.35, -5, 200]] },
    { cls: 'tera', venue: 'sound', name: { da: 'Tera Cup', en: 'Tera Cup' }, wind: 210, races: [
      [5, 7, 'wl', 1, 0.4, 0.3, 4, 150], [7, 9, 'tri', 1, 0.5, 0.35, -6, 180]] },
    { cls: 'feva', venue: 'sound', name: { da: 'Feva Duo', en: 'Feva Duo' }, wind: 200, races: [
      [5, 9, 'wl', 1, 0.45, 0.3, 5, 150], [7, 10, 'tri', 1, 0.5, 0.35, -5, 180], [9, 11, 'wl', 2, 0.55, 0.4, 7, 220]] },
    { cls: 'zest', venue: 'sound', name: { da: 'Zest Trophy', en: 'Zest Trophy' }, wind: 240, races: [
      [5, 8, 'wl', 1, 0.4, 0.3, -4, 150], [7, 10, 'tri', 1, 0.5, 0.4, 6, 180], [9, 11, 'wl', 2, 0.55, 0.45, -7, 220]] },
    { cls: 'ilca', venue: 'sound', name: { da: 'ILCA Øresund', en: 'ILCA Øresund' }, wind: 225, races: [
      [7, 10, 'wl', 1, 0.5, 0.35, 5, 160], [9, 12, 'tri', 1, 0.55, 0.4, -6, 190], [11, 14, 'wl', 2, 0.6, 0.45, 8, 230]] },
    { cls: '29er', venue: 'sound', name: { da: '29er Skiff Series', en: '29er Skiff Series' }, wind: 215, races: [
      [5, 11, 'wl', 1, 0.5, 0.35, 4, 150], [7, 13, 'wl', 2, 0.55, 0.4, -6, 200], [9, 14, 'tri', 1, 0.6, 0.45, 7, 190], [11, 16, 'wl', 2, 0.65, 0.5, -8, 230]] },
    { cls: 'hboat', venue: 'sound', name: { da: 'H-båd Nordhavn', en: 'H-boat Nordhavn' }, wind: 250, races: [
      [5, 9, 'wl', 1, 0.4, 0.3, 5, 170], [7, 11, 'tri', 1, 0.5, 0.35, -5, 200], [9, 13, 'wl', 2, 0.55, 0.4, 7, 240]] },
    { cls: 'j70', venue: 'sound', name: { da: 'J70 Sound Series', en: 'J70 Sound Series' }, wind: 205, races: [
      [5, 11, 'wl', 1, 0.45, 0.35, 5, 160], [7, 13, 'wl', 2, 0.5, 0.4, -6, 210], [9, 15, 'tri', 1, 0.55, 0.45, 7, 200], [11, 17, 'wl', 2, 0.6, 0.5, -8, 240]] },
  ];
  const COURSE_TXT = {
    wl: { da: 'op-og-ned-bane (kryds og læns)', en: 'windward-leeward course' },
    tri: { da: 'trekantbane (kryds, slør, slør)', en: 'triangle course (beat, reach, reach)' },
  };
  const acts = [];
  SERIES.forEach((s, si) => {
    const bn = (KOS.Boats && KOS.Boats.get(s.cls) || {}).name || s.cls;
    s.races.forEach((r, ri) => {
      const [fleet, kn, course, laps, gust, shift, bias, targetS] = r;
      const id = 'race.' + s.cls + '.' + (ri + 1);
      const ct = COURSE_TXT[course];
      acts.push({
        id, mode: 'race', area: 'race', boat: s.cls, order: 10 + si * 10 + ri, icon: ri === s.races.length - 1 ? 'trophy' : 'flag',
        minutes: Math.round(targetS / 60 + 2), difficulty: Math.min(5, 1 + Math.floor(si / 2) + (ri > 1 ? 1 : 0)),
        unlock: ri === 0 ? (si === 0 ? null : { stars: BOAT_STARS[s.cls] || 0 }) : { after: 'race.' + s.cls + '.' + ri },
        title: { da: s.name.da + ' · Sejlads ' + (ri + 1), en: s.name.en + ' · Race ' + (ri + 1) },
        desc: {
          da: bn + ' mod ' + fleet + ' andre både på en ' + ct.da + (laps > 1 ? ', ' + laps + ' omgange' : '') + '. {wind} vind.',
          en: bn + ' against ' + fleet + ' other boats on a ' + ct.en + (laps > 1 ? ', ' + laps + ' laps' : '') + '. {wind} of wind.',
        },
        params: {
          series: s.cls, race: ri + 1, races: s.races.length, venue: s.venue, course, laps, fleet,
          windDeg: s.wind + (ri % 2 ? 12 : -8) * (si % 2 ? 1 : -1), windKn: kn, gust, shift, bias, targetS,
          seed: 101 + si * 17 + ri * 5,
        },
      });
    });
  });
  KOS.Activities.add(acts);
  // the live race entry (docs/specs/live-race.md 5.1): in no list, no stars, no progress; started only by the lobby with host.live
  KOS.Activities.add({ id: 'race.live', mode: 'race', area: 'race', liveRace: true, pickHidden: true, order: 999, icon: 'flag',
    title: { da: 'Live-kapsejlads', en: 'Live race' }, desc: { da: '', en: '' }, params: {} });

  // ======================================================================== helpers (pure)
  const NAMES = ['Freja', 'Oscar', 'Ida', 'Malthe', 'Alma', 'Noah', 'Clara', 'Viggo', 'Ellen', 'Karl', 'Asta', 'Johan', 'Sofie', 'Lukas', 'Ella', 'Storm', 'Agnes', 'Valdemar', 'Liva', 'Aksel', 'Silke', 'Bertram'];
  const HULLS = ['#e8323c', '#1a7fd4', '#18a957', '#ffd21f', '#8a5cf6', '#ff7a3d', '#13b5c8', '#e85aa8', '#ffffff', '#2b3a55', '#9fd36b', '#c0c6d0'];
  const CLASS_FLAG = {
    opti: { bg: '#ffffff', fg: '#1a5fd4', txt: 'OP' }, tera: { bg: '#18a957', fg: '#fff', txt: 'T' },
    feva: { bg: '#ff7a3d', fg: '#fff', txt: 'F' }, zest: { bg: '#13b5c8', fg: '#fff', txt: 'Z' },
    ilca: { bg: '#e8323c', fg: '#fff', txt: 'IL' }, '29er': { bg: '#1d2433', fg: '#ffd21f', txt: '29' },
    hboat: { bg: '#1a5fd4', fg: '#fff', txt: 'H' }, j70: { bg: '#ffd21f', fg: '#1d2433', txt: 'J' },
  };
  // shortened 5-4-1-0 sequence (sim seconds before the gun)
  const SEQ = { warn: 60, prep: 48, one: 12 };
  const PRE = 68; // the run starts this many seconds before the gun
  // the room config (3.1) as race params: fleet 0 (the other boats are remote players), one race, no series
  function liveParams(cfg) {
    cfg = cfg || {};
    const laps = Math.max(1, Math.min(3, Math.round(+cfg.laps) || 1));
    return { venue: cfg.venue === 'bay' ? 'bay' : 'sound', course: cfg.course === 'tri' ? 'tri' : 'wl', laps, windDeg: +cfg.windDeg || 0, windKn: +cfg.windKn || 8,
      gust: +cfg.gust || 0, shift: +cfg.shift || 0, bias: 0, targetS: 150 + (laps - 1) * 70, seed: Math.round(+cfg.seed) || 1,
      fleet: 0, series: 'live', race: 1, races: 1 };
  }

  function flagSvg(kind, cls) {
    const box = (inner, bg) => '<svg viewBox="0 0 36 26" class="race-flagsvg" aria-hidden="true"><rect x="0.5" y="0.5" width="35" height="25" rx="2" fill="' + bg + '" stroke="rgba(0,0,0,.35)"/>' + inner + '</svg>';
    if (kind === 'P') return box('<rect x="11" y="7.5" width="14" height="11" fill="#fff"/>', '#1a5fd4');
    if (kind === 'X') return box('<rect x="15" y="0.5" width="6" height="25" fill="#1a5fd4"/><rect x="0.5" y="10" width="35" height="6" fill="#1a5fd4"/>', '#ffffff');
    const c = CLASS_FLAG[cls] || CLASS_FLAG.opti;
    return box('<text x="18" y="18" text-anchor="middle" font-size="' + (c.txt.length > 1 ? 12 : 15) + '" font-weight="900" fill="' + c.fg + '" font-family="ui-rounded,Segoe UI,system-ui,sans-serif">' + c.txt + '</text>', c.bg);
  }

  function starsForPlace(place, n, assist) {
    if (place === 1) return 3;
    if (assist === 'easy') return place <= Math.max(2, Math.ceil(n / 3)) ? 3 : place <= Math.ceil(n * 2 / 3) ? 2 : 1;
    if (assist === 'pro') return place <= Math.max(2, Math.ceil(n / 4)) ? 2 : 1;
    return place <= Math.max(2, Math.ceil(n / 2)) ? 2 : 1;
  }

  // ---- results table on the app's results screen (module level: the instance is gone by then)
  function injectTable(screen) {
    if (screen !== 'results') return;
    const lr = KOS.App && KOS.App.run && KOS.App.run.lastResult;
    const tb = lr && lr.result && lr.result.raceTable;
    if (!tb || !lr.activity || lr.activity.mode !== 'race') return;
    const card = document.querySelector('#screen-results .results-card');
    if (!card || card.querySelector('.race-rtable')) return;
    const esc = KOS.UI.esc;
    const wrap = document.createElement('div');
    wrap.className = 'race-rtable';
    let h = '<div class="race-rt-head">' + KOS.UI.iconSvg('trophy') + '<span>' + esc(t('race.res.table')) + '</span></div><table><thead><tr><th>' + esc(t('race.res.pos')) +
      '</th><th class="l">' + esc(t('race.res.boat')) + '</th><th>' + esc(t('race.res.time')) + '</th><th>' + esc(t('race.res.pts')) + '</th></tr></thead><tbody>';
    tb.rows.forEach(r => {
      h += '<tr class="' + (r.me ? 'me' : '') + (r.place <= 3 ? ' pod p' + r.place : '') + '"><td><b class="race-medal">' + r.place + '</b></td><td class="l"><i class="race-dot" style="background:' + esc(r.color) + '"></i>' +
        esc(r.name) + ' <small>' + esc(r.sailNo) + '</small>' + (r.ocs ? ' <em class="race-x">X</em>' : '') + '</td><td>' + (r.dnf ? esc(t('live.res.dnf')) : r.timeMs == null ? '<small>' + esc(t('race.res.still')) + '</small>' : (r.est ? '<small>' + esc(t('race.res.est')) + '</small>' : '') + esc(KOS.UI.fmtTime(r.timeMs))) +
        '</td><td>' + r.pts + '</td></tr>';
    });
    h += '</tbody></table>';
    if (tb.series) h += '<div class="race-rt-series">' + KOS.UI.iconSvg('medal') + esc(tb.series) + '</div>';
    wrap.innerHTML = h;
    const stats = card.querySelector('.results-stats');
    if (stats) card.insertBefore(wrap, stats); else card.appendChild(wrap);
  }
  if (KOS.Events && KOS.Events.on) KOS.Events.on('screen', injectTable);

  // ======================================================================== 3. the mode
  KOS.Modes.register('race', { kind: 'sea', create(host, activity) { return createRace(host, activity); } });

  function createRace(host, activity) {
    const LIVE = host.live || null; // live race (docs/specs/live-race.md 5): a thin session facade; every live branch sits behind it
    const WATCH = !!(LIVE && LIVE.role === 'watch'); // "Kun vært": big-screen overview, no own boat
    const MPS = LIVE ? KOS.MPState : null;
    const CONTACT = !!(LIVE && !WATCH && LIVE.cfg.contact !== false); // boats collide and the rules apply between players (host setting)
    const P = Object.assign({ series: 'opti', race: 1, races: 1, venue: 'sound', course: 'wl', laps: 1, fleet: 5, windDeg: 220, windKn: 8,
      gust: 0.4, shift: 0.3, bias: 0, targetS: 160, seed: 7 }, activity.params || {}, LIVE ? liveParams(LIVE.cfg) : {});
    const assist = LIVE && LIVE.cfg.help === 'locked' ? 'normal' : (host.assist || 'easy');
    const venue = KOS.World.get(P.venue || 'sound');
    const rand = U.rng((P.seed || 1) * 7919 + 3);
    const wantBoat = LIVE ? LIVE.cfg.boat : (activity.boat || host.boat);
    const clsId = KOS.Boats.get(wantBoat) ? wantBoat : 'opti';
    const cls = KOS.Boats.get(clsId);
    const L = cls.length;
    const profile = host.profile || {};
    const wd = U.rad(P.windDeg);
    const S = {
      phase: 'pre', clock: LIVE ? -LIVE.countdownS : -PRE, raceT: 0, hudT: 0, ambT: 0, rankT: 0, tips: {}, tipT: -99, introT: 0,
      sig: {}, flags: { cls: false, P: false, X: false }, xT: 0, ff: false, fin: [], finishT: -1, result: null,
      pen: null, penServed: 0, penOwedEnd: 0, fouls: 0, cool: {}, place: 0, lastPlace: 0, topKn: 0, startQ: null,
      shiftRef: null, shiftT: 0, gustOn: false, laylines: assist === 'easy', boardT: 0, waitT: 0, done: false,
    };

    // ---------------------------------------------------------------- course geometry
    const up = U.vec(wd), right = U.vec(wd + Math.PI / 2);
    const nBoats = LIVE ? Math.max(1, LIVE.grid.length) : P.fleet + 1;
    // live: the signal sequence is compressed to the room's countdown, the gun stays at clock 0 (spec 5.2)
    const KS = LIVE ? LIVE.countdownS / PRE : 1;
    const SQ = { warn: SEQ.warn * KS, prep: SEQ.prep * KS, one: SEQ.one * KS };
    const lineLen = Math.max(28, 1.9 * L * nBoats + 14);
    // beat length: scale so that a good boat sails the course in about targetS seconds
    // mark spots in (u = upwind, r = to the right) metres from the line centre. The leeward marks sit off the pin end,
    // clear of the start area.
    const side = (B) => -lineLen / 2 - Math.max(10, 3 * L) - 0.08 * B;
    const LAY = {
      // live up-and-down: windward and leeward mark share one axis (parallel to the wind), so the route reads as up and down, never as a triangle
      m1: B => [B, LIVE && P.course === 'wl' && P.laps > 1 ? 0.6 * side(B) : 0],
      m2: B => P.course === 'tri' ? [0.5 * B, -0.75 * B] : [0.12 * B, side(B)],
      m3: B => P.course === 'tri' ? [0.1 * B, side(B)] : [-0.15 * B, side(B)],
    };
    // Live races follow the Dansk Sejlunion standard courses (dansksejlunion.dk, "Kapsejladsbanen"). u = upwind, r = to the right (so r < 0 is to port).
    //  op/ned: 1 on top, 1a just to port of it and a little below, gate 2s/2b above the line; start-1-1a-[2s/2b-1-1a]-finish, the finish is the start line (blue flags)
    //  trekant: 1 on top, 2 the wing mark to port, gate 3s/3b; start-1-2-3-[1-3]-finish, the finish is its own line ABOVE mark 1, crossed upwind
    const DSU = !!LIVE || P.course === 'tri'; // single-player triangles sail the DSU trekant too (gate 3s/3b, own finish line); single-player W-L keeps its own layout
    const dsuLay = B => {
      const gw = Math.max(10 * L, 28), gu = Math.max(0.12 * B, 8 * L + 10), d1a = U.clamp(6 * L, 14, Math.max(14, 0.12 * B));
      // trekant in the DSU drawing's proportions (B = the beat to 1): 2 at 68 % up / 55 % to port, the gate centred 22 % up and 17 % wide,
      // the finish centred at 120 %. The floors are in boat lengths only, so a short course keeps its shape (fixed metres squashed it).
      if (P.course === 'tri') { const tw = Math.max(0.17 * B, 5 * L), tu = Math.max(0.22 * B, 4 * L + 6); return { m1: [B, 0], m2: [0.68 * B, -0.55 * B], gs: [tu, -tw / 2], gb: [tu, tw / 2], gm: [tu, 0], fin: [B + Math.max(0.2 * B, 4 * L + 8), 0] }; }
      return { m1: [B, 0], m1a: [B - 0.5 * d1a, -d1a], gs: [gu, -gw / 2], gb: [gu, gw / 2], gm: [gu, 0] };
    };
    function coursePts(B, O) {
      const at = (u, r) => ({ x: O.x + up.x * u + right.x * r, y: O.y + up.y * u + right.y * r });
      if (DSU) {
        const D = dsuLay(B), m1 = at(...D.m1), gm = at(...D.gm), pts = [at(-0.05 * B, 0), m1];
        if (P.course === 'tri') { pts.push(at(...D.m2), gm); for (let l = 1; l < P.laps; l++) pts.push(m1, gm); pts.push(at(...D.fin)); }
        else { pts.push(at(...D.m1a)); for (let l = 1; l < P.laps; l++) pts.push(gm, m1, at(...D.m1a)); pts.push(at(0, 0)); }
        return pts;
      }
      const m1 = at(...LAY.m1(B));
      const pts = [at(-0.05 * B, 0), m1];
      if (P.course === 'tri') {
        const m2 = at(...LAY.m2(B)), m3 = at(...LAY.m3(B));
        pts.push(m2, m3);
        for (let l = 1; l < P.laps; l++) pts.push(m1, m3);
        pts.push(at(0, 0));
      } else {
        const m2 = at(...LAY.m2(B));
        for (let l = 1; l < P.laps; l++) pts.push(m2, m1);
        pts.push(at(0, 0));
      }
      return pts;
    }
    const RT = (KOS.SailMode && KOS.SailMode.routeTime) || ((c, tws, w, pts) => { let s = 0; for (let i = 1; i < pts.length; i++) s += U.dist(pts[i - 1], pts[i]) / 1.5; return s; });
    const t1 = RT(cls, P.windKn, wd, coursePts(100, { x: 0, y: 0 })), t2 = RT(cls, P.windKn, wd, coursePts(200, { x: 0, y: 0 }));
    const slope = (t2 - t1) / 100, icpt = t1 - slope * 100;
    const B = U.clamp((P.targetS * 0.8 - icpt) / Math.max(0.05, slope), Math.max(KOS.World.tune('bay', 'minB'), 20 * L), KOS.World.tune('bay', 'maxB'));

    function okSpot(x, y, margin) {
      if (KOS.World.isSolid(venue, x, y)) return false;
      if (KOS.World.depthAt(venue, x, y) < (cls.draft || 1) + 0.6) return false;
      if (KOS.World.inZone(venue, x, y, 'swim')) return false;
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * TAU, px = x + Math.cos(a) * margin, py = y + Math.sin(a) * margin;
        if (KOS.World.isSolid(venue, px, py) || KOS.World.inZone(venue, px, py, 'swim') || KOS.World.depthAt(venue, px, py) < (cls.draft || 1) + 0.3) return false;
      }
      return true;
    }
    function fits(O) {
      const at = (u, r) => ({ x: O.x + up.x * u + right.x * r, y: O.y + up.y * u + right.y * r });
      if (DSU) { const D = dsuLay(B); return [at(0, -lineLen / 2 - 10), at(0, lineLen / 2 + 10), at(-Math.max(40, 12 * L), 0), at(-20, -lineLen / 2), at(-20, lineLen / 2)].concat(Object.keys(D).map(k => at(...D[k]))).concat(D.fin ? [at(D.fin[0], D.fin[1] - lineLen / 2 - 10), at(D.fin[0], D.fin[1] + lineLen / 2 + 10)] : [], [at(B * 0.5, -0.7 * B), at(B * 0.5, 0.4 * B)]).every(p => okSpot(p.x, p.y, 12)); }
      const probes = [at(0, -lineLen / 2 - 10), at(0, lineLen / 2 + 10), at(B + 15, 0), at(-Math.max(40, 12 * L), 0), at(B * 0.5, -B * 0.4), at(B * 0.5, B * 0.4),
        at(B * 0.5, -0.7 * B), at(-20, -lineLen / 2), at(-20, lineLen / 2), at(...LAY.m2(B)), at(...LAY.m3(B))];
      return probes.every(p => okSpot(p.x, p.y, 12));
    }
    let O = null, originFallback = false; // originFallback: no fits() spot in 260 tries, the origin is the unchecked area centre (spec 6 sweep flag)
    const area = venue.courseArea || (P.venue === 'bay' ? KOS.World.anchor('bay', 'courseArea') : { x: venue.spawn.x, y: venue.spawn.y, r: 400 });
    for (let k = 0; k < 260 && !O; k++) {
      const rr = k === 0 ? 0 : area.r * Math.sqrt(rand()), a = rand() * TAU;
      const c = { x: area.x + Math.cos(a) * rr, y: area.y + Math.sin(a) * rr };
      const o = { x: c.x - up.x * B * 0.4, y: c.y - up.y * B * 0.4 };
      if (fits(o)) O = o;
    }
    if (!O) { originFallback = true; O = { x: area.x - up.x * B * 0.4, y: area.y - up.y * B * 0.4 }; }
    const at = (u, r) => ({ x: O.x + up.x * u + right.x * r, y: O.y + up.y * u + right.y * r });

    const bias = U.rad(P.bias || 0), h = lineLen / 2;
    const pin = Object.assign(at(h * Math.sin(bias), -h * Math.cos(bias)), { kind: 'pin', r: 0.9, id: 'pin', start: true, line: true }); // start: no mark-room here before the start (RRS 18.1)
    const com = Object.assign(at(-h * Math.sin(bias), h * Math.cos(bias)), { kind: 'committee', r: 3.4, id: 'committee', heading: wd, start: true, line: true }); // line: a line's end, the inside boat is the one on its side
    const line = { a: pin, b: com };
    let nrm = U.vec(U.bearing(pin, com) + Math.PI / 2);
    if (nrm.x * up.x + nrm.y * up.y < 0) nrm = { x: -nrm.x, y: -nrm.y };
    const sOf = (x, y) => (x - pin.x) * nrm.x + (y - pin.y) * nrm.y; // > 0 = course side
    const mid = { x: (pin.x + com.x) / 2, y: (pin.y + com.y) / 2 };
    let m1, marks, m2 = null, m3 = null, fpin = null, fcom = null, gateM = null;
    if (DSU) {
      const D = dsuLay(B), mk = (pt, o) => Object.assign(at(...pt), { kind: 'orange', r: 1.2 }, o);
      m1 = mk(D.m1, { round: 'port', label: '1', id: 'm1', upwind: true });
      marks = [m1];
      const g3 = P.course === 'tri' ? '3' : '2';
      const gs = mk(D.gs, { round: 'starboard', label: g3 + 's', id: 'g' + g3 + 's' }), gb = mk(D.gb, { round: 'port', label: g3 + 'b', id: 'g' + g3 + 'b' });
      gateM = Object.assign(at(...D.gm), { kind: 'gate', r: 1.2, label: g3 + 's/' + g3 + 'b', id: 'g' + g3, gate: [gs, gb] });
      if (P.course === 'tri') {
        m2 = mk(D.m2, { round: 'port', label: '2', id: 'm2' }); m3 = gateM;
        marks.push(m2, gs, gb);
        fpin = Object.assign(at(D.fin[0], D.fin[1] - h), { kind: 'finish', r: 0.9, id: 'fpin', line: true });
        fcom = Object.assign(at(D.fin[0], D.fin[1] + h), { kind: 'committee', r: 3.4, id: 'fcommittee', heading: wd, line: true });
      } else {
        marks.push(mk(D.m1a, { kind: 'yellow', round: 'port', label: '1a', id: 'm1a' }));
        if (P.laps > 1) { m2 = gateM; marks.push(gs, gb); }
      }
    } else {
      m1 = Object.assign(at(...LAY.m1(B)), { kind: 'orange', round: 'port', label: '1', r: 1.2, id: 'm1', upwind: true });
      marks = [m1];
      if (P.course === 'tri') {
        m2 = Object.assign(at(...LAY.m2(B)), { kind: 'orange', round: 'port', label: '2', r: 1.2, id: 'm2' });
        m3 = Object.assign(at(...LAY.m3(B)), { kind: 'orange', round: 'port', label: '3', r: 1.2, id: 'm3' });
        marks.push(m2, m3);
      } else if (P.laps > 1) {
        m2 = Object.assign(at(...LAY.m2(B)), { kind: 'orange', round: 'port', label: '2', r: 1.2, id: 'm2' });
        marks.push(m2);
      }
      }
    // the sequence every boat sails: start, marks..., finish (W-L finishes downwind through the line, triangle upwind)
    const seq = [{ type: 'start' }];
    if (DSU) {
      const m1a = marks.find(m => m.id === 'm1a');
      if (P.course === 'tri') { seq.push({ type: 'mark', m: m1 }, { type: 'mark', m: m2 }, { type: 'mark', m: gateM }); for (let l = 1; l < P.laps; l++) seq.push({ type: 'mark', m: m1 }, { type: 'mark', m: gateM }); }
      else { seq.push({ type: 'mark', m: m1 }, { type: 'mark', m: m1a }); for (let l = 1; l < P.laps; l++) seq.push({ type: 'mark', m: gateM }, { type: 'mark', m: m1 }, { type: 'mark', m: m1a }); }
    } else if (P.course === 'tri') { seq.push({ type: 'mark', m: m1 }, { type: 'mark', m: m2 }, { type: 'mark', m: m3 }); for (let l = 1; l < P.laps; l++) seq.push({ type: 'mark', m: m1 }, { type: 'mark', m: m3 }); }
    else { seq.push({ type: 'mark', m: m1 }); for (let l = 1; l < P.laps; l++) seq.push({ type: 'mark', m: m2 }, { type: 'mark', m: m1 }); }
    // the finish is crossed the way the boat arrives from the last mark: from the course side towards the start side ('down'); only a last
    // mark on the pre-start side would turn that round. (It used to be 'up' on the triangle: the last leg comes from the course side, so it never counted.)
    // Geometry only, never the course name: 'down' = the last mark is on the course side (cross towards the start side), 'up' = the other way round,
    // 'any' = the last leg runs nearly along the line (within ~15 degrees), so either direction counts once all marks are rounded.
    // the finish line: the start line, or (live triangle) its own line above mark 1
    const FL = fpin ? { a: fpin, b: fcom, nrm: up, mid: { x: (fpin.x + fcom.x) / 2, y: (fpin.y + fcom.y) / 2 }, sep: true } : { a: pin, b: com, nrm, mid, sep: false };
    const sOfF = (x, y) => (x - FL.a.x) * FL.nrm.x + (y - FL.a.y) * FL.nrm.y;
    const lpF = f => ({ x: U.lerp(FL.a.x, FL.b.x, f), y: U.lerp(FL.a.y, FL.b.y, f) });
    const finDirFrom = pt => { const sv = sOfF(pt.x, pt.y), dd = Math.hypot(pt.x - FL.mid.x, pt.y - FL.mid.y) || 1; return Math.abs(sv) / dd < 0.26 ? 'any' : sv > 0 ? 'down' : 'up'; };
    const finOk = (dir, a0, a1) => dir === 'any' ? (a0 >= 0 && a1 < 0) || (a0 <= 0 && a1 > 0) : dir === 'down' ? (a0 >= 0 && a1 < 0) : (a0 <= 0 && a1 > 0);
    { const lm = seq[seq.length - 1]; seq.push({ type: 'finish', dir: finDirFrom(lm.type === 'mark' ? lm.m : FL.mid) }); }
    const ptOf = it => it.type === 'mark' ? it.m : it.type === 'finish' ? FL.mid : mid;
    const legLen = seq.map((it, i) => i === 0 ? 0 : U.dist(ptOf(seq[i - 1]), ptOf(it)));
    const remAfter = seq.map((_, i) => legLen.slice(i + 1).reduce((a, b) => a + b, 0));
    function legKind(i) {
      const it = seq[i]; if (!it) return 'done';
      if (it.type === 'start') return 'start';
      const from = ptOf(seq[i - 1]), to = ptOf(it);
      const a = Math.abs(U.wrapPi(U.bearing(from, to) - wd));
      const k = a < U.rad(70) ? 'beat' : a > U.rad(150) ? 'run' : 'reach';
      return it.type === 'finish' && k === 'beat' ? 'beat' : k;
    }
    const zoneR = 3 * L;
    const roundR = Math.min(Math.max(22, 7 * L), 0.4 * B);
    const collMarks = marks.concat([pin, com], fpin ? [fpin, fcom] : []);

    // ---------------------------------------------------------------- wind
    const wind = KOS.Wind.create({ dir: wd, speed: P.windKn, gust: P.gust, shift: P.shift, seed: P.seed,
      bounds: { x0: mid.x - 300, y0: mid.y - 300, x1: mid.x + 300, y1: mid.y + 300 } });
    for (let i = 0; i < 240; i++) wind.update(0.5);
    const env = { wind, venue, assist, t: 0 };

    // ---------------------------------------------------------------- boats
    const crew2 = cls.crew >= 2;
    const names = NAMES.filter(n => n.toLowerCase() !== String(profile.name || '').trim().toLowerCase());
    for (let i = names.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const x = names[i]; names[i] = names[j]; names[j] = x; }
    const fs = KOS.AI.fleetSkill(profile, assist, KOS.Storage && KOS.Storage.totalStars ? KOS.Storage.totalStars() : 0); // fleet strength follows the player's level
    const skillR = [fs.lo, fs.hi];
    const lvl = U.clamp((P.race - 1) / Math.max(1, P.races - 1), 0, 1) * 0.08;
    const boats = [];
    const startRow = (i) => { // spread along below the line
      const f = (i + 0.5) / nBoats;
      const r = U.lerp(-lineLen * 0.55, lineLen * 0.55, f);
      const u = -Math.max(22, 7 * L) - (i % 2) * Math.max(8, 2.5 * L);
      return at(u, r);
    };
    const mySlot = LIVE ? Math.max(0, LIVE.grid.findIndex(g => g.id === LIVE.myId)) : Math.floor(nBoats / 2);
    const myGrid = LIVE ? LIVE.grid.find(g => g.id === LIVE.myId) : null;
    const pStart = startRow(mySlot);
    const startSpeed = U.ms(cls.polar(Math.PI / 2, P.windKn)) * 0.5;
    const me = KOS.Physics.createBoat(clsId, { x: pStart.x, y: pStart.y, heading: U.wrapPi(wd - Math.PI / 2 - 0.2), speed: startSpeed, isPlayer: true,
      sailNo: 'DEN ' + (profile.sailNo || 1), name: myGrid ? myGrid.name : profile.name || t('race.hud.you'), colors: myGrid && myGrid.color ? { hull: myGrid.color } : profile.boatColor ? { hull: profile.boatColor } : undefined });
    me.noTag = true;
    if (WATCH) me.hidden = true; else boats.push(me); // the watching host has no boat; me stays as an unseen camera anchor
    const ai = [];
    let slot = 0;
    for (let i = 0; i < P.fleet; i++) {
      if (slot === Math.floor(nBoats / 2)) slot++;
      const p = startRow(slot++);
      const nm = crew2 ? names[(2 * i) % names.length] + ' & ' + names[(2 * i + 1) % names.length] : names[i % names.length];
      const short = names[(crew2 ? 2 * i : i) % names.length];
      const b = KOS.Physics.createBoat(clsId, { x: p.x, y: p.y, heading: U.wrapPi(wd + (i % 2 ? 1 : -1) * (Math.PI / 2 + 0.2)), speed: startSpeed,
        sailNo: 'DEN ' + (100 + Math.floor(rand() * 899)), name: nm, colors: { hull: HULLS[(i + P.seed) % HULLS.length] } });
      b.short = short;
      const skill = U.clamp(U.lerp(skillR[0], skillR[1], i / Math.max(1, P.fleet - 1)) + lvl + (rand() - 0.5) * 0.08, 0.05, 0.98);
      b.helm = KOS.AI.createHelm(b, { skill, aggression: 0.3 + rand() * 0.5, seed: P.seed * 31 + i });
      b.pace = KOS.AI.paceFor(skill, fs);
      boats.push(b); ai.push(b);
    }
    // the other players: remote boats, posed from the interpolation buffer, never stepped by our physics (spec 5.2)
    const remotes = [], byRid = {};
    if (LIVE) {
      for (const g of LIVE.grid) {
        if (g.id === LIVE.myId) continue;
        const p = startRow(g.slot);
        const b = KOS.Physics.createBoat(clsId, { x: p.x, y: p.y, heading: U.wrapPi(wd + (g.slot % 2 ? 1 : -1) * (Math.PI / 2 + 0.2)), speed: startSpeed,
          sailNo: 'DEN ' + (100 + g.id), name: g.name, colors: { hull: g.color || HULLS[g.id % HULLS.length] } });
        b.short = g.name; b.remote = true; b.rid = g.id; b.buf = new MPS.Buffer();
        boats.push(b); remotes.push(b); byRid[g.id] = b;
      }
    }
    // per-boat race tracker
    const mkRc = () => ({ leg: 0, wind: 0, minD: 1e9, prevB: null, ocs: false, started: false, finT: null, place: 0, rem: 0, pen: null, wrongTip: false, startT: null });
    boats.forEach(b => { b.rc = mkRc(); });
    if (WATCH) me.rc = mkRc();
    // AI course = our sequence (index for index), the start line first; plan.leg keeps each helm in step with our tracker
    const lp = f => ({ x: U.lerp(pin.x, com.x, f), y: U.lerp(pin.y, com.y, f) });
    // each boat aims at its own bit of the finish line, so the fleet doesn't pile up at the middle
    const courseFor = f => seq.map(it => it.type === 'mark' ? (it.m.gate ? (g => ({ x: g.x, y: g.y, round: g.round }))(it.m.gate[f < 0.5 ? 0 : 1]) : { x: it.m.x, y: it.m.y, round: it.m.round || 'port' }) : it.type === 'finish' ? { line: [lpF(Math.max(0.05, f - 0.12)), lpF(Math.min(0.95, f + 0.12))] } : { line: [pin, com] });
    let park = at(-Math.max(30, 8 * L), lineLen / 2 + Math.max(25, 5 * L)); // where finished boats wait (below the committee boat)
    if (!okSpot(park.x, park.y, 8)) park = at(-Math.max(30, 8 * L), -lineLen / 2 - Math.max(25, 5 * L));
    const planFor = i => ({ course: courseFor(0.2 + 0.6 * ((i * 0.618 + 0.3) % 1)), start: { line: [pin, com], t0: LIVE ? LIVE.countdownS : PRE }, marks, mode: 'race', leg: 0 });
    boats.forEach((b, i) => { b.plan = planFor(i); });
    const parkPlan = { target: { x: park.x, y: park.y, r: 6 }, leg: 0 };
    let controls = KOS.Physics.controls();
    controls.autoTrim = assist !== 'pro';
    controls.autoHike = assist === 'easy';
    // the marks a boat is bound for next (RRS 18.1: mark-room only between boats heading for the same mark; a gate = both its marks)
    const nextMarkIds = b => {
      const it = b.rc && seq[b.rc.leg];
      if (!it) return null;
      if (it.type === 'mark') return it.m.gate ? it.m.gate.map(g => g.id) : [it.m.id];
      return it.type === 'finish' ? [FL.a.id, FL.b.id] : [pin.id, com.id];
    };
    const monitor = KOS.Rules.monitor({ mode: 'race', cooldown: 1, splitContact: !!LIVE, nextMark: nextMarkIds, react: true }); // react: time to react (R15 / R16, spec A6)

    // ---------------------------------------------------------------- scene, input, HUD
    const scene = new KOS.SailScene(host.canvas, { tilt: host.tilt, tiltAuto: host.tiltAuto, venue, wind, boats, follow: WATCH ? null : me, marks: marks.concat([pin], fpin ? [fpin] : []), lines: [{ a: pin, b: com, kind: 'start' }].concat(fpin ? [{ a: fpin, b: fcom, kind: 'finish' }] : []),
      showWindArrow: true, showNoGo: false, showLaylines: false });
    const pathLine = { a: { x: 0, y: 0 }, b: { x: 0, y: 0 }, kind: 'path' };
    scene.addOverlay(drawWorld);
    // under tilt the committee boat is a depth-sorted scene prop (its mast must not paint over boats south of it); flat keeps the overlay call
    scene.props.push({ x: com.x, y: com.y, draw(ctx, sc, tl) { if (KOS.Sprites && KOS.Sprites.drawCommittee) KOS.Sprites.drawCommittee(ctx, com.x, com.y, wd, { t: sc.t, windDir: wind.dir, flags: committeeFlags(), tilt: tl }); } });
    if (fcom) scene.props.push({ x: fcom.x, y: fcom.y, draw(ctx, sc, tl) { if (KOS.Sprites && KOS.Sprites.drawCommittee) KOS.Sprites.drawCommittee(ctx, fcom.x, fcom.y, wd, { t: sc.t, windDir: wind.dir, flags: ['#0b5fd0'], tilt: tl }); } });
    if (!WATCH) scene.addOverlay(drawTargetArrow, { screen: true });
    let userZoom = 1;
    function applyZoom() {
      if (WATCH) return;
      const small = Math.min(scene.w, scene.h) < 600;
      const span = (44 + 5.5 * L) * (small ? 0.85 : 1);
      scene.setZoom(1);
      const base = scene.baseZoom() / (1 + U.clamp(Math.abs(me.speed) / 25, 0, 0.35));
      scene.setZoom(Math.sqrt(scene.w * scene.h) * (small ? 1.3 : 1) / span / base * userZoom);
    }
    applyZoom();
    // course overview first, then ease in on the boat
    const fx = fpin ? [fpin.x, fcom.x] : [], fy = fpin ? [fpin.y, fcom.y] : [];
    const cb = { x0: Math.min(...fx, pin.x, com.x, m1.x, (m2 || m1).x, (m3 || m1).x, me.x) - 20, y0: Math.min(...fy, pin.y, com.y, m1.y, (m2 || m1).y, (m3 || m1).y, me.y) - 20,
      x1: Math.max(...fx, pin.x, com.x, m1.x, (m2 || m1).x, (m3 || m1).x, me.x) + 20, y1: Math.max(...fy, pin.y, com.y, m1.y, (m2 || m1).y, (m3 || m1).y, me.y) + 20 };

    // big screen: frame every mark, the start/finish line and the boats, and keep the leader board's side of the screen free
    function watchRect() {
      const pts = [pin, com].concat(marks, fpin ? [fpin, fcom] : [], remotes);
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const p of pts) { if (!p || !isFinite(p.x) || !isFinite(p.y)) continue; x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
      x0 -= 25; y0 -= 25; x1 += 25; y1 += 25;
      const pad = Math.min(60, scene.w * 0.05), side = scene.w >= 700;
      if (side) { // board on the right: the course gets the left part of the screen
        const bw = board && board.getBoundingClientRect().width || Math.min(scene.w * 0.46, Math.max(320, Math.min(560, scene.w * 0.27)));
        const f = U.clamp((scene.w - bw - 28 - pad) / scene.w, 0.4, 1);
        x1 = x0 + (x1 - x0) / f;
      } else { const f = 0.62; y1 = y0 + (y1 - y0) / f; } // phone: board docked at the bottom
      return { x0, y0, x1, y1, pad };
    }
    function fitCourse() {
      scene.resize();
      if (scene.w <= 160 || scene.h <= 160) return;
      if (WATCH) { const r = watchRect(); scene.fit(r, r.pad); } else scene.fit(cb, Math.min(60, scene.w * 0.12));
    }

    const extra = [{ id: 'ff', icon: 'forward', labelKey: 'race.btn.ff', key: 'G' }, { id: 'layl', icon: 'compass', labelKey: 'race.btn.layl', key: 'L' }].filter(x => !LIVE || x.id !== 'ff'); // no fast-forward on a shared clock
    if (assist !== 'easy') extra.push({ id: 'turn', icon: 'turn', labelKey: 'input.turn', key: 'T' });
    const NOCTRL = { on() {}, emit() {}, highlight() {}, detach() {}, setSheet() {}, setIdealSheet() {}, state: {} };
    const ctrl = WATCH ? NOCTRL : KOS.Input.attach(host.layer, Object.assign({
      layout: 'sail', spinnaker: cls.hasSpinnaker !== 'none', spinnakerKind: cls.hasSpinnaker === 'asym' ? 'asym' : 'spi',
      hike: assist !== 'easy', hikeKeel: !!cls.keel, autoTrim: controls.autoTrim, pauseButton: false, extraButtons: extra,
    }, KOS.SailAids.inputOpts(cls, assist))); // + daggerboard button / jib slider on Normal/Pro
    const aids = WATCH ? { apply() {}, tick() {}, keys() { return ''; } } : KOS.SailAids.create({ ctrl, boat: me, assist, coach: txt => say(txt) });
    ctrl.on('ff', () => { if (!LIVE && S.phase === 'pre' && S.clock < -14) { S.ff = !S.ff; sfx('whoosh', { vol: 0.5 }); ctrl.highlight('ff', S.ff); } });
    ctrl.on('layl', () => { S.laylines = !S.laylines; sfx('rigClick'); ctrl.highlight('layl', S.laylines); if (S.laylines) tip('laylines'); });
    ctrl.on('turn', () => { if (S.pen) { S.pen.auto = true; sfx('tap'); } });
    ctrl.highlight('layl', S.laylines);
    host.layer.classList.add('race-layer');
    // portrait phones: spol frem / laylines live in the ⋯ menu (css hides the round buttons there); 'turn' stays on screen while a penalty is owed
    host.menuItems = [
      { id: 'ff', icon: 'forward', labelKey: 'race.btn.ff', show: () => !LIVE && S.phase === 'pre' && S.clock < -14, on: () => S.ff, run: () => ctrl.emit('ff') },
      { id: 'layl', icon: 'compass', labelKey: 'race.btn.layl', on: () => S.laylines, run: () => ctrl.emit('layl') },
    ];

    const hud = KOS.UI.hud(host.layer, WATCH ? ['wind', 'timer'] : ['wind', 'speed', 'timer', 'place']);
    const panel = document.createElement('div');
    panel.className = 'race-panel glass';
    panel.addEventListener('click', () => panel.classList.toggle('rp-open')); // portrait phones: the one-line chip expands to the full panel (css)
    host.layer.appendChild(panel);
    const card = document.createElement('div');
    card.className = 'race-card';
    host.layer.appendChild(card);
    let cardTimer = null, coachH = null;
    let board = null;

    const handlers = {
      'boat:tack': e => { if (e.boat === me) sfx('tack'); },
      'boat:gybe': e => { if (e.boat === me) { sfx('gybe'); scene.shake(0.2); } },
      'boat:irons': e => { if (e.boat === me && S.phase !== 'pre') tip('irons'); },
      'boat:heelWarn': e => { if (e.boat === me && !controls.autoHike) { tip('heel'); ctrl.highlight('hike', true); setTimeout(() => ctrl.highlight('hike', false), 2500); } },
      'boat:plane': e => { if (e.boat === me) { sfx('whoosh', { vol: 0.7 }); floatText(t('race.fx.plane'), '#3ee08f'); } },
      'boat:capsize': e => { if (e.boat === me) { sfx('splash'); tip('capsize', true); } },
      'boat:collide': e => { if (e.a === me || e.b === me) sfx('bump', { vol: Math.min(1, 0.3 + (e.speed || 0) / 3) }); },
    };
    for (const k in handlers) KOS.Events.on(k, handlers[k]);
    const onWheel = e => { if (e.target.closest && e.target.closest('.kc,.race-board')) return; e.preventDefault(); userZoom = U.clamp(userZoom * (e.deltaY > 0 ? 0.9 : 1.1), 0.4, 2.5); applyZoom(); };
    host.layer.addEventListener('wheel', onWheel, { passive: false });

    // ==================================================================== small helpers
    function sfx(name, o) { try { KOS.Audio && KOS.Audio.play(name, o); } catch (e) { /* audio optional */ } }
    function floatText(str, color, x, y, size) { if (scene.effects) scene.effects.text(x != null ? x : me.x, y != null ? y : me.y - 2, str, { color: color || '#fff', size: size || 22 }); }
    function tip(key, force, vars) {
      if (S.tips[key] && !force) return;
      if (env.t - S.tipT < 5 && !force) return;
      S.tips[key] = true; S.tipT = env.t;
      coachH = KOS.UI.coach(t('race.tip.' + key, vars), { ms: 5600 });
    }
    function say(text, ms, mood) { S.tipT = env.t; coachH = KOS.UI.coach(text, { ms: ms || 5600, mood }); }
    function hideCoach() { try { if (coachH && coachH.close) coachH.close(true); if (coachIntro && coachIntro.close) coachIntro.close(true); } catch (e) { /* optional */ } }
    function showCard(kind, title, sub) {
      card.className = 'race-card show ' + kind;
      card.innerHTML = '<div class="rc-ico">' + KOS.UI.iconSvg(kind === 'good' ? 'check' : kind === 'warn' ? 'info' : 'penalty') + '</div><div class="rc-txt"><b>' + KOS.UI.esc(title) + '</b>' +
        (sub ? '<span>' + KOS.UI.esc(sub) + '</span>' : '') + '</div>';
      clearTimeout(cardTimer);
      cardTimer = setTimeout(() => { card.className = 'race-card'; }, 6500);
    }
    function mmss(s) { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }

    // ==================================================================== start sequence
    function signals() {
      const T = -S.clock; // seconds to the gun
      if (!S.sig.warn && T <= SQ.warn) { S.sig.warn = true; S.flags.cls = true; sfx('horn'); if (!WATCH) say(t(LIVE ? 'race.sig.warnLive' : 'race.sig.warn')); pulseFlags(); }
      if (!S.sig.prep && T <= SQ.prep) { S.sig.prep = true; S.flags.P = true; sfx('horn'); if (!WATCH) say(t('race.sig.prep')); pulseFlags(); setTimeout(() => biasTip(), 6500); }
      if (!S.sig.one && T <= SQ.one) { S.sig.one = true; S.flags.P = false; sfx('hornLong'); if (!WATCH) say(t('race.sig.one')); pulseFlags(); if (S.ff) { S.ff = false; ctrl.highlight('ff', false); } }
      if (S.sig.one && T <= 5 && T > 0) { const n = Math.ceil(T); if (S.beep !== n) { S.beep = n; sfx('countdown', { pitch: 1 + (5 - n) * 0.05 }); } }
      if (S.ff && T <= 15) { S.ff = false; ctrl.highlight('ff', false); }
      if (T <= 0) gun();
    }
    function biasTip() {
      if (destroyed || S.phase !== 'pre' || Math.abs(P.bias || 0) < 3 || assist === 'pro') return;
      tip('bias', false, { end: t(P.bias > 0 ? 'race.tip.biasPin' : 'race.tip.biasBoat') });
    }
    function pulseFlags() { panel.classList.remove('pulse'); void panel.offsetWidth; panel.classList.add('pulse'); }
    function gun() {
      S.phase = 'race'; S.flags.cls = false; S.ff = false;
      host.layer.classList.add('race-go');
      sfx('horn', { vol: 1 });
      if (WATCH) { pulseFlags(); return; }
      let anyOcs = false;
      for (const b of boats) {
        if (b.remote) continue; // remote boats report their own start (state flags)
        const rc = b.rc;
        let s;
        if (b === me) { const f = U.vec(b.heading, L / 2); s = sOf(b.x + f.x, b.y + f.y); rc.ocs = s > 0.1; }
        else { s = sOf(b.x, b.y); rc.ocs = s > 0.3; }
        const hl = b.helm || (b === me && autopilot);
        if (rc.ocs && hl && b.plan && b.plan.start) { hl.ocs = true; hl._ocsN = nrm; hl._gunChecked = b.plan.start.t0; } // the helm must return too (the tracker judges the bow, the helm the centre)
        if (!rc.ocs && s > 0) { rc.started = true; rc.startT = 0; setLeg(b, 1); }
        if (rc.ocs) anyOcs = true;
      }
      if (anyOcs) { S.flags.X = true; S.xT = 30; setTimeout(() => sfx('hornShort'), 450); }
      if (me.rc.ocs) {
        S.startQ = 'ocs'; sfx('whistle'); floatText(t('race.fx.ocs'), '#ff4d5e'); say(t('race.sig.ocs'), 7000, 'oops');
        showCard('bad', t('race.flag.X'), t('race.startQ.ocs'));
      } else {
        say(anyOcs ? t('race.sig.go') + ' ' + t('race.sig.ocsOthers') : t('race.sig.go'), 4000, 'wow');
        if (me.rc.started) startBonus(0);
      }
      pulseFlags();
    }
    function startBonus(late) {
      if (S.startQ) return;
      const dLine = Math.abs(sOf(me.x, me.y));
      if (late < 1.6 && dLine < 3 * L) { S.startQ = 'perfect'; floatText(t('race.fx.perfect'), '#ffd25e', null, null, 26); sfx('coin', { pitch: 1.3 }); if (scene.effects) scene.effects.stars(me.x, me.y, 16); }
      else if (late < 4) { S.startQ = 'good'; floatText(t('race.fx.good'), '#9fe7ff'); sfx('coin'); }
      else S.startQ = 'late';
    }

    // ==================================================================== race progress per boat
    function setLeg(b, n) { b.rc.leg = n; if (b.plan) b.plan.leg = n; resetLeg(b.rc); }
    function resetLeg(rc) { rc.gp = null; rc.wind = 0; rc.minD = 1e9; rc.prevB = null; rc.wrongTip = false; }
    function track(b, px, py) {
      const rc = b.rc;
      if (rc.finT != null) return;
      const s0 = sOf(px, py), s1 = sOf(b.x, b.y);
      const crossed = U.segCross(px, py, b.x, b.y, pin.x, pin.y, com.x, com.y);
      const it = seq[rc.leg];
      if (S.phase === 'pre') return;
      const hl = b.helm || (b === me ? autopilot : null);
      if (hl && !rc.ocs && hl.leg > rc.leg && hl.leg < seq.length && (rc.leg >= 1 || s1 > 0)) { if (rc.leg === 0) { rc.started = true; rc.startT = S.raceT; } setLeg(b, hl.leg); return; } // trust the AI helm's own rounding
      if (it.type === 'start') {
        if (rc.ocs) {
          // our own boat is back only when the whole hull is on the pre-start side (the gun judged its bow; RRS 22.1 / 30.1);
          // the AI helms (and the autopilot) steer by the centre, so their tracker judges the centre as before
          let back = s1 < -0.3;
          if (b === me && !autopilot) { const f = U.vec(b.heading, L / 2); back = Math.max(sOf(b.x + f.x, b.y + f.y), sOf(b.x - f.x, b.y - f.y)) < 0; }
          if (back) {
            rc.ocs = false;
            if (b === me) { say(t('race.sig.ocsOk'), 4000); sfx('pop'); }
          }
          return;
        }
        if (crossed && s0 <= 0 && s1 > 0) {
          rc.started = true; rc.startT = S.raceT; setLeg(b, 1);
          if (b === me) { startBonus(S.raceT); sfx('hornShort', { vol: 0.4 }); }
        }
        return;
      }
      if (it.type === 'finish') {
        const f0 = sOfF(px, py), f1 = sOfF(b.x, b.y), crossedF = U.segCross(px, py, b.x, b.y, FL.a.x, FL.a.y, FL.b.x, FL.b.y);
        const ok = finOk(it.dir, f0, f1);
        let fin = crossedF && ok;
        if (crossedF && !ok && b === me && !autopilot && !WATCH) { if (env.t - (S.wrongFinT || -99) > 6) { S.wrongFinT = env.t; tip('finishWrong', true); } }
        if (!fin && ((b.helm && b.helm.finished) || (b === me && autopilot && autopilot.finished))) fin = true; // the AI helm judged it
        if (fin) { rc.byLine = crossedF && ok; finished(b); }
        return;
      }
      // a mark: winding number of the bearing mark→boat (string rule). Port rounding = anticlockwise = negative.
      const m = it.m, d = U.dist(b, m);
      if (m.gate) { // a gate: either mark counts, each rounded its own way (s = to starboard, b = to port) from inside the gate
        const gp = rc.gp || (rc.gp = m.gate.map(() => ({ prev: null, wind: 0, minD: 1e9 })));
        let done = false;
        m.gate.forEach((gk, k) => { const g = gp[k], bb2 = U.heading(b.x - gk.x, b.y - gk.y); if (g.prev != null) g.wind += U.wrapPi(bb2 - g.prev); g.prev = bb2; const dd = U.dist(b, gk); if (dd < g.minD) g.minD = dd; if (g.minD < roundR && g.wind * (gk.round === 'port' ? -1 : 1) > 2.2) done = true; });
        if (done) { setLeg(b, rc.leg + 1); if (b === me) markRounded(m); }
        return;
      }
      const bb = U.heading(b.x - m.x, b.y - m.y);
      if (rc.prevB != null) rc.wind += U.wrapPi(bb - rc.prevB);
      rc.prevB = bb;
      if (d < rc.minD) rc.minD = d;
      if (rc.minD < roundR && rc.wind < -2.2) {
        setLeg(b, rc.leg + 1);
        if (b === me) markRounded(m);
      } else if (b === me && rc.minD < roundR && rc.wind > 2.2 && !rc.wrongTip) { rc.wrongTip = true; tip('wrongSide', true); sfx('whistle', { vol: 0.5 }); }
    }
    function markRounded(m) {
      sfx('bell'); sfx('coin', { pitch: 1.15 });
      floatText(t('race.fx.mark', { n: m.label }) + (S.place ? ' · ' + t('race.fx.place', { n: S.place }) : ''), '#ffb547', m.x, m.y - 2);
      if (scene.effects) { scene.effects.stars(m.x, m.y, 14); scene.effects.ripple(m.x, m.y, 4, 1); }
      KOS.Input.haptic && KOS.Input.haptic(20);
      if (seq[me.rc.leg] && seq[me.rc.leg].type === 'finish') { tip('lastLeg', true); }
      else if (legKind(me.rc.leg) === 'beat' && !S.laylines) tip('laylines');
    }
    function finished(b, ms) {
      const rc = b.rc;
      rc.finT = ms != null ? ms / 1000 : S.raceT;
      if (LIVE && b === me) { // the official time carries +20 s per penalty turn still owed (spec 5.2 no. 6)
        const owed = S.pen ? Math.ceil((S.pen.need - Math.abs(S.pen.acc)) / TAU - 0.01) : 0;
        rc.finT += Math.max(0, owed) * 20;
        sendFin(); // not delivered (the socket is away or half-open): sent again until the server confirms it (finRetry)
      }
      S.fin.push(b);
      const place = S.fin.length;
      rc.place = place;
      if (b === me) playerFinished(place);
      else {
        const near = !WATCH && U.dist(b, me) < 150;
        sfx('hornShort', { vol: WATCH ? 0.9 : near ? 0.5 : 0.2 });
        if (WATCH && scene.effects) scene.effects.confetti(b.x, b.y, 50);
        if (near || WATCH) floatText(place + '.', '#ffffff', b.x, b.y - 2, 18);
      }
    }
    function playerFinished(place) {
      S.phase = 'finish'; S.waitT = 0;
      host.layer.classList.add('race-done');
      hideCoach();
      sfx('hornLong');
      if (place <= 3) { sfx('cheer', { vol: 0.6 }); }
      if (place === 1) { try { KOS.UI.confetti(); } catch (e) { /* optional */ } }
      if (scene.effects) { scene.effects.confetti(me.x, me.y, place === 1 ? 160 : 80); scene.effects.text(me.x, me.y - 4, place === 1 ? t('race.fx.win') : t('race.fx.finish'), { color: '#ffd25e', size: 34 }); }
      scene.shake(0.3);
      buildBoard();
    }

    // ==================================================================== rules: fouls, mark touches, penalty turns
    function onFoul(f) {
      const now = env.t;
      if (S.phase === 'pre' && !S.sig.prep) return; // rules apply from the preparatory signal
      if (f.type === 'mark') {
        const b = f.offender;
        if (!b || b.remote || b.rc.finT != null) return; // remote boats judge their own mark touches
        const key = b.id + '|m|' + (f.mark && f.mark.id);
        const wasCool = S.cool[key] > now;
        S.cool[key] = now + (wasCool ? 12 : 25); // one penalty per mark visit: staying in contact does not charge again
        if (wasCool) return;
        if (f.mark && (f.mark.id === 'committee' || f.mark.id === 'fcommittee')) return;
        penalize(b, 1, 'R31', f);
        return;
      }
      const a = f.offender, v = f.victim;
      if (LIVE && a !== me && v !== me) return; // two other players: their business
      if (!a || !v || a.rc.finT != null || v.rc.finT != null) return;
      const other = a === me ? v : a;
      if (S.flog && other.remote) S.near[other.rid] = now; // a close call or contact with this boat: its phone's verdict may count (onFoulMsg)
      if (turningPen(v)) return; // RRS 22.2: a boat taking a penalty keeps clear and has no right of way (no chain of penalties round a spinning boat)
      if (f.excused) { // RRS 15/16: the give-way boat had no time to keep clear: no penalty for anyone, the reason says why
        if (S.flog && other.remote && f.contact) S.flog.excuse(other.rid, LIVE.serverNow()); // and the other phone's "you fouled me" does not count
        const k = 'ex|' + a.id + '|' + v.id;
        if (f.contact && (a === me || v === me) && !(S.cool[k] > now)) { S.cool[k] = now + 12; say(t(f.reasonKey, f.reasonVars || {}), 5000); }
        return;
      }
      const gap = KOS.Rules.hullGap ? KOS.Rules.hullGap(a, v) : 0;
      if (!f.contact) { // close call, no contact: the coach warns the player once in a while, no penalty
        if (a === me && gap < 0.4 * L && now > (S.closeT || 0)) { S.closeT = now + 25; say(t(f.reasonKey, f.reasonVars || {}), 5000, 'oops'); sfx('whistle', { vol: 0.4 }); }
        return;
      }
      const rel = Math.hypot(vxOf(a) - vxOf(v), vyOf(a) - vyOf(v)); // measured before the bump took the speed out of it (spec A8)
      // a gentle rub is not worth a penalty. Review round 3 (deviation from A8's 0.35 m/s): with the player's boat in it 0.15 m/s, so a
      // windward boat that sags onto a leeward one at 10 degrees (Optimist speed) is penalised; below that the offender still hears
      // about it. Between two AI boats 0.35 (an AI-only reason: they sail in tight packs, and their avoidance is tuned to that)
      if (rel < (a === me || v === me ? CONTACT_REL : 0.35)) {
        if (a === me && now > (S.rubT || 0)) { S.rubT = now + 12; say(t('rules.contact', { offender: t('rules.you'), victim: v.short || v.name }) + ' ' + t(f.reasonKey, f.reasonVars || {}), 5000, 'oops'); }
        return;
      }
      if (a === me && now < (S.myFoulT || 0)) return;
      const key = S.flog ? pairKey(a, v) : a.id + '|' + v.id; // live: one incident is one incident, whichever boat a later re-judge blames
      if (S.cool[key] > now) return;
      if (S.flog && other.remote) { // live: both phones judge the contact and tell each other (spec A10)
        const act = S.flog.own(other.rid, a === me, LIVE.serverNow());
        S.cool[key] = now + 12; // also when the other phone settled it: the same contact (e.g. R22 during that penalty turn) is not judged again
        if (!act) return; // this pair already has a verdict for this incident (ours, or the other phone's)
        if (act === 'send') { LIVE.send({ t: 'foul', o: a.rid, r: f.rule }); penalize(a, 2, f.rule, f); return; }
        // we blame our own boat: say so, and wait for the other phone's verdict on the same contact (it may blame its own boat too,
        // at the edge of a time-to-react window); then the lower id turns (FoulLog.recvSelf), else we take it when the hold ends
        LIVE.send({ t: 'foul', o: other.rid, r: f.rule, s: 1 });
        S.myFoulT = now + 15;
        S.selfQ.push({ rid: other.rid, f, at: now + TOLD_HOLD + 0.2 + Math.min(1, (LIVE.rtt || 0) / 1000) });
        return;
      }
      S.cool[key] = now + 12;
      if (a === me) S.myFoulT = now + 15;
      penalize(a, 2, f.rule, f);
    }
    const CONTACT_REL = 0.15; // m/s closing speed: a contact with the player's boat at least this hard costs a penalty turn
    const pairKey = (a, b) => (String(a.id) < String(b.id) ? a.id + '|' + b.id : b.id + '|' + a.id);
    // taking its penalty turn right now (rules.js penTurning); a boat that only owes one and sails on keeps its rights
    const turningPen = b => !!(b.rc.pen && b.rc.pen.turning);
    // the hold is over: take the penalty our own monitor gave us, unless the other phone's message settled the incident meanwhile
    function settleSelf(q) {
      if (!S.flog.settle(q.rid, LIVE.serverNow()) || me.rc.finT != null || S.unofficial) return;
      penalize(me, 2, q.f.rule, q.f);
    }
    const vxOf = b => (b.cvx !== undefined ? b.cvx : b.vx), vyOf = b => (b.cvy !== undefined ? b.cvy : b.vy);
    // another phone says our boat fouled theirs: we take the penalty if our own verdict did not already (de-duplicated per pair, spec A10)
    const TOLD_RULES = ['R10', 'R11', 'R12', 'R13', 'R15', 'R17', 'R18', 'R22', 'R23'];
    const TOLD_HOLD = 0.3; // s: our own monitor judges the same contact first, so its excuse (R15/R16: nobody) can veto the message
    function onFoulMsg(m) {
      if (!m || !byRid[m.from] || WATCH || S.unofficial || TOLD_RULES.indexOf(m.r) < 0) return;
      if (m.self) { S.flog.recvSelf(m.from, LIVE.serverNow()); S.cool[pairKey(me, byRid[m.from])] = env.t + 12; return; } // its boat takes the penalty: ours does not, for this incident
      (S.foulQ || (S.foulQ = [])).push({ m, at: env.t + TOLD_HOLD });
    }
    function applyFoulMsg(m) {
      const b = byRid[m.from], now = env.t;
      if (!b || S.unofficial) return;
      if (S.phase === 'pre' && !S.sig.prep) return;
      // only a boat we saw close by (a contact or close call in the last 2 s, or touching now) can hand us a penalty:
      // a buggy or modified client must not be able to send "foul" to everyone on the course
      const seen = S.near[b.rid] !== undefined && now - S.near[b.rid] <= 2;
      if (!seen && !(KOS.Rules.hullGap(me, b) < 0.5 * L)) return;
      if (me.rc.finT != null || b.rc.finT != null || turningPen(b)) return; // as onFoul: a boat taking a penalty has no right of way (RRS 22.2)
      if (now < (S.myFoulT || 0)) return;
      if (!S.flog.recv(b.rid, LIVE.serverNow())) return;
      S.cool[pairKey(me, b)] = now + 12;
      S.myFoulT = now + 15;
      const who = b.short || b.name;
      penalize(me, 2, m.r, { type: 'foul', offender: me, victim: b, rule: m.r, contact: true, reasonKey: 'race.pen.told', reasonVars: { other: who, rule: KOS.Rules.ruleName(m.r) } });
    }
    function penalize(b, sev, rule, f) {
      const turns = 1; // RRS rule 44: one turn (one tack and one gybe) for Part 2 fouls and rule 31 alike
      if (b === me) {
        S.fouls++;
        sfx('whistle');
        const title = rule === 'R31' ? t('race.rule.R31') : KOS.Rules.ruleName(rule);
        const why = rule === 'R31' ? t('race.rule.R31text') : t(f.reasonKey, f.reasonVars || {});
        if (assist === 'easy' || (LIVE && !LIVE.cfg.pen)) { // live: the host can switch the penalty turns off
          showCard('warn', t('race.pen.warn') + ' · ' + title, null);
          say(why + ' ' + t('race.pen.easy'), 8000, 'oops');
          return;
        }
        addPen(b, turns);
        showCard('bad', title, t('race.pen.title360'));
        say(why + ' ' + t('race.pen.do360'), 8500, 'oops');
        ctrl.highlight('turn', true);
        return;
      }
      if (b.remote) { // another player broke a rule against us: they judge and penalise themselves, we only tell our sailor
        if (f && f.victim === me && rule !== 'R31') { showCard('good', t('race.pen.rightTitle'), KOS.Rules.ruleName(rule)); say(t('race.pen.right', { offender: b.short || b.name }), 5000); }
        return;
      }
      // an AI boat broke a rule
      if (f && f.victim === me) {
        showCard('good', t('race.pen.rightTitle'), KOS.Rules.ruleName(rule));
        say(t('race.pen.right', { offender: b.short || b.name }), 5000);
      }
      if (assist === 'easy' && f && f.victim !== me && rule !== 'R31') return; // easy: AI only turns when it fouled you or a mark
      addPen(b, turns);
      if (U.dist(b, me) < 120) floatText(t('race.pen.ai'), '#ff9a3d', b.x, b.y - 3, 16);
    }
    function addPen(b, turns) {
      const rc = b.rc;
      if (!rc.pen) rc.pen = { need: 0, acc: 0, prevH: b.heading, auto: false, dir: 0, T: 0 };
      rc.pen.need += turns * TAU;
      if (b === me) { S.pen = rc.pen; host.layer.classList.add('race-pen'); }
    }
    function penStep(b, dt) {
      const p = b.rc.pen; if (!p) return;
      p.T += dt;
      const dh = U.wrapPi(b.heading - p.prevH); p.prevH = b.heading;
      if (!p.dir && Math.abs(p.acc + dh) > 0.4) p.dir = Math.sign(p.acc + dh);
      p.acc += dh;
      // RRS 22.2: no right of way only while the turn is being taken. A rounding in the zone is not a penalty turn; a boat stuck
      // head to wind half way round (slow or in irons) is still taking it
      const it = seq[b.rc.leg], zm = it && it.type === 'mark' ? (it.m.gate || [it.m]) : [];
      // ...but only while the turn can still be a rounding of the nearest of those marks: its rounding direction (port = a left turn),
      // where it lies off the bow and the next leg's course (a turn that runs well past that is a 360)
      let zo = {};
      if (zm.length) {
        const m = zm.reduce((x, y) => (U.dist(b, y) < U.dist(b, x) ? y : x)), nx = seq[b.rc.leg + 1];
        zo = { round: (m.round || m.side) === 'starboard' ? 1 : -1, mrb: U.angDiff(b.heading, U.bearing(b, m)), h: b.heading };
        if (nx) zo.next = U.bearing(m, ptOf(nx));
      }
      KOS.Rules.penTurning(p, dh, dt, { twa: U.wrapPi(wind.dir - b.heading), zone: zm.some(m => U.dist(b, m) < 3 * L + 1), sailing: b.speed > 0.5 * cls.uRef && !b.inIrons, ...zo });
      if (Math.abs(p.acc) >= p.need - 0.05) {
        b.rc.pen = null;
        if (b === me) {
          S.pen = null; S.penServed += Math.round(p.need / TAU);
          host.layer.classList.remove('race-pen'); ctrl.highlight('turn', false);
          sfx('coin', { pitch: 1.2 }); floatText(t('race.pen.done'), '#3ee08f');
          if (scene.effects) scene.effects.stars(me.x, me.y, 10);
        }
      }
    }
    // steer a penalty turn: keep turning one way, but build speed on a close reach first if the boat would stall head to wind
    function penControls(b, c) {
      const p = b.rc.pen;
      if (!p) return c;
      p.ctl = true; // the game steers the turn: it is being taken (rules.js penTurning)
      const twa = U.wrapPi(wind.dir - b.heading), sg = twa >= 0 ? 1 : -1;
      if (!p.dir) p.dir = -sg; // first bear away
      const back = b.speed < -0.05 && assist !== 'easy' ? -1 : 1;
      if (p.build) {
        p.buildT += KOS.DT;
        const H = U.wrapPi(wind.dir - sg * (cls.noGo + 0.45));
        c.rudder = U.clamp(U.angDiff(b.heading, H) * 2.5, -1, 1) * back;
        if (b.speed > 0.85 * cls.uRef || p.buildT > 10) p.build = false;
      } else {
        const a = Math.abs(twa), into = sg === p.dir; // turning towards the wind (a tack is coming)
        c.rudder = p.dir * (into && a < cls.noGo + 0.25 ? 1 : 0.8) * back;
        if (into && a > cls.noGo + 0.1 && a < cls.noGo + 0.6 && b.speed < 0.7 * cls.uRef) { p.build = true; p.buildT = 0; }
      }
      c.spinnaker = false; c.autoTrim = true; c.trimBias = 0;
      return c;
    }

    // ==================================================================== ranking
    function rank() {
      for (const b of boats) {
        const rc = b.rc;
        if (rc.finT != null) { rc.rem = LIVE ? -1e6 + rc.finT : -1e6 + rc.place; continue; }
        const it = seq[rc.leg];
        let d;
        if (it.type === 'start') d = U.dist(b, mid) + (rc.ocs ? 50 : 0);
        else d = U.dist(b, ptOf(it));
        rc.rem = d + remAfter[rc.leg] + (rc.pen ? (rc.pen.need - Math.abs(rc.pen.acc)) / TAU * 3 * L : 0);
      }
      const order = boats.slice().sort((a, b) => a.rc.rem - b.rc.rem);
      order.forEach((b, i) => { if (LIVE || b.rc.finT == null) b.rc.place = i + 1; });
      return order;
    }
    let order = boats.slice();

    // ==================================================================== instance
    let destroyed = false;
    let coachIntro = null;
    let introCard = null;
    function closeIntroCard() {
      if (!introCard) return;
      const el = introCard; introCard = null;
      host.layer.classList.remove('has-intro-card');
      el.classList.add('out');
      setTimeout(() => el.remove(), 380);
    }
    function beginRace() {
      if (!introCard) return;
      closeIntroCard();
      sfx('whistle', { vol: 0.5 });
      const touch = KOS.Input.isTouchDevice ? KOS.Input.isTouchDevice() : false;
      coachIntro = KOS.UI.coach(t(P.venue === 'bay' ? 'race.introBay' : 'race.intro') + (touch ? '' : '  ' + t('race.keys') + aids.keys()), { ms: 6000 });
    }
    function buildIntroCard() {
      const el = document.createElement('div');
      el.className = 'school-card race-intro-card';
      el.innerHTML = '<div class="sc-in">' +
        '<div class="sc-kicker">' + KOS.UI.iconSvg('flag') + '<span>' + KOS.UI.esc(t('race.card.kicker')) + '</span></div>' +
        '<h2 class="sc-title">' + KOS.UI.esc(t('race.card.title')) + '</h2>' +
        '<p class="sc-intro">' + KOS.UI.esc(t('race.card.goal')) + '</p>' +
        '<p class="sc-intro" style="opacity:.75;font-size:.85em">' + KOS.UI.esc(t('race.card.skip')) + '</p>' +
        '<button type="button" class="btn btn-primary btn-big sc-go">' + KOS.UI.iconSvg('play') + '<span>' + KOS.UI.esc(t('race.card.go')) + '</span></button>' +
        '</div>';
      host.layer.appendChild(el);
      host.layer.classList.add('has-intro-card');
      el.querySelector('.sc-go').addEventListener('click', e => { e.stopPropagation(); beginRace(); });
      el.addEventListener('pointerdown', e => e.stopPropagation());
      return el;
    }
    function start() {
      introCard = LIVE ? null : buildIntroCard(); // live: the lobby was the intro
      if (WATCH) { board = document.createElement('div'); board.className = 'race-board rb-watch glass'; host.layer.appendChild(board); buildWatchUi(); }
      if (WATCH) for (const b of boats) { cb.x0 = Math.min(cb.x0, b.x - 20); cb.y0 = Math.min(cb.y0, b.y - 20); cb.x1 = Math.max(cb.x1, b.x + 20); cb.y1 = Math.max(cb.y1, b.y + 20); } // the big screen shows the whole grid too
      fitCourse();
      if (host.settings && host.settings.music) { try { KOS.Audio.music('race'); } catch (e) { /* optional */ } }
      ambient();
      paintPanel(true);
    }

    // ==================================================================== live race (docs/specs/live-race.md 5)
    const REMOTE_CTL = KOS.Physics.controls();
    const REMOTE_PEN = { need: TAU, acc: 0 }, REMOTE_TURN = { need: TAU, acc: 0, turning: true }; // only shown (tag arrow, standings) and the rules (R22 while turning); never stepped
    const PK = { x: 0, y: 0, heading: 0, speed: 0, heel: 0, spinnaker: false, capsized: false, penalty: false, turning: false, hiking: false, tack: 'starboard', r13: false, rc: null };
    S.flog = LIVE && !WATCH ? new MPS.FoulLog(LIVE.myId, 2000) : null;
    S.near = {}; S.foulQ = []; S.selfQ = []; // per remote rid: env.t of our last contact / close call with it; foul messages held for TOLD_HOLD
    // the connection banner (spec E1): 'retry' "Forbinder igen…"; 'away' (15 s) "Forbindelsen er væk – vi prøver stadig" + "Prøv nu";
    // 'gone' the race ended while we were away and nobody has its table; 'replaced' the race is open in another window
    const banner = LIVE ? document.createElement('div') : null;
    const BANNER_KEYS = { retry: 'live.reconnecting', away: 'live.stillTrying', gone: 'live.rejoinGone', replaced: 'live.replaced' };
    function paintBanner(mode) {
      if (!banner) return;
      S.netMode = mode || '';
      banner.hidden = !mode;
      banner.classList.toggle('is-away', mode === 'away');
      banner.classList.toggle('has-tiny', mode === 'away'); // the smallest phones: "Ingen forbindelse" + "Prøv nu", never cut off
      banner.innerHTML = mode ? '<span class="nb-long">' + KOS.UI.esc(t(BANNER_KEYS[mode])) + '</span><span class="nb-short">' + KOS.UI.esc(t(BANNER_KEYS[mode] + 'Short')) + '</span>' +
        (mode === 'away' ? '<span class="nb-tiny">' + KOS.UI.esc(t('live.stillTryingTiny')) + '</span>' : '') + (mode === 'away' ? '<button type="button" class="btn btn-sm btn-primary" data-net="try">' + KOS.UI.esc(t('live.tryNow')) + '</button>' : '') : '';
    }
    if (banner) {
      banner.className = 'race-live-banner'; banner.setAttribute('role', 'status'); paintBanner('');
      banner.addEventListener('click', e => { if (e.target.closest('[data-net]')) { sfx('tap'); LIVE.retryNow && LIVE.retryNow(); } });
      host.layer.appendChild(banner);
    }
    const liveOffs = [];
    // network overlay for real-device testing: #diag=1 (remembered, see diag.js) or #net=1 -> clock offset, rtt, and per remote boat buffer depth, state age, arrival lag, correction
    let netEl = null, netT = 0;
    if (LIVE) {
      let on = false;
      try { on = /[#&](diag|net)=1/.test(location.hash || '') || localStorage.getItem('kos.diag') === '1'; } catch (e) { /* private mode */ }
      if (on) { netEl = document.createElement('pre'); netEl.className = 'race-netdiag'; host.layer.appendChild(netEl); }
    }
    function netDiagTick(dt) {
      if (!netEl) return;
      netT += dt;
      if (netT < 0.25) return;
      netT = 0;
      const nowS = LIVE.serverNow(), c = LIVE.clk || {};
      const f = (v, d) => (Number.isFinite(v) ? v.toFixed(d) : '-');
      const lines = ['clock off ' + Math.round(LIVE.offset) + ' ms  err ' + f(c.err, 0) + '  rtt ' + Math.round(LIVE.rtt) + '/' + f(c.lastRtt, 0) + ' jit ' + f(c.jit, 0),
        'sync pongs ' + (c.pongs || 0) + ' steps ' + (c.steps || 0) + ' resync ' + (c.resyncs || 0) + ' last ' + (c.lastPong ? Math.round((performance.now() - c.lastPong) / 1000) + 's' : '-'),
        'race ' + f(S.clock, 2) + ' s (shared ' + f((nowS - LIVE.T0) / 1000, 2) + ')  display ' + f(KOS.App && KOS.App.run && KOS.App.run.rafMs ? 1000 / KOS.App.run.rafMs : NaN, 0) + ' Hz'];
      for (const b of remotes) {
        const i = b.buf.info(nowS);
        lines.push((b.short || b.rid) + (b.lost ? ' LOST' : '') + ' buf ' + i.depth + ' age ' + i.age + ' ms  lag ' + i.lat + ' ms  gap ' + i.gap + '  ' + (i.stamped ? 'stamped' : 'LEGACY') + '  corr ' + f(i.corr, 1) + ' m');
      }
      netEl.textContent = lines.join('\n');
    }
    // sim steps still owed to the shared race clock (catch-up capped at 5 s of sim per frame)
    // Catch-up (spec 5.2): a lag of a few frames is simulated step by step. A big lag (the page was in the background, the screen was off,
    // the clock offset stepped, or this is a reloaded page) is NOT simulated open-loop: that flew the boat ~300 m away with stale controls
    // and then left it parked ahead of the shared clock. The time is skipped instead (wind, signals and clocks advance, the boat stays
    // where it is) and only the last second is sailed. A restore after a reload sails the real gap (up to 30 s) from the restored pose.
    const CATCH_MAX = 2.5, CATCH_KEEP = 1.0;
    S.catchMax = CATCH_MAX; S.skips = 0; S.skippedS = 0; S.skipTo = -1e9;
    function skipStep(dt) {
      env.t += dt; S.clock += dt; wind.update(dt);
      if (S.phase === 'pre') signals();
      if (S.phase !== 'pre') S.raceT += dt;
    }
    function skipAhead(dt) {
      let guard = 0;
      while (S.clock < S.skipTo - dt * 0.5 && guard++ < 20000) {
        if (S.rest && !S.rest.done && S.clock >= S.rest.clock - dt * 0.5) break;
        skipStep(dt);
      }
      if (S.skipTo <= S.clock + dt * 0.5) S.skipTo = -1e9;
      if (S.rest && !S.rest.done && S.clock >= S.rest.clock - dt * 0.5) applyRestore();
    }
    function liveSteps(dt) {
      // a page that was closed and came back waits (max 1.5 s) for the server's copy of its last state BEFORE the shared clock is caught up:
      // skipping first put the clock past the state's time, the restore was refused and the boat started over at the start line
      if (S.holdSend) return 0;
      let lag = (LIVE.serverNow() - LIVE.T0) / 1000 - S.clock;
      const restoring = !!(S.rest && !S.rest.done); // after the restore the catch-up safety nets (skip a big lag, rewind a clock that ran ahead) work again
      if (lag > S.catchMax && !restoring) {
        S.skipTo = Math.max(S.skipTo, S.clock + lag - CATCH_KEEP); S.skips++; S.skippedS += lag - CATCH_KEEP; S.sendNow = true;
      }
      if (lag < -CATCH_MAX && !restoring && (S.phase === 'race' ? lag + S.clock >= 0 : S.phase === 'pre' && lag + S.clock < 0)) { S.clock += lag; env.t += lag; S.rewinds = (S.rewinds || 0) + 1; lag = 0; } // same phase on both sides: rewind the clock, the boat stays where it is
      if (S.skipTo > S.clock || (S.rest && !S.rest.done)) {
        skipAhead(dt || KOS.DT);
        lag = (LIVE.serverNow() - LIVE.T0) / 1000 - S.clock;
        if (lag > S.catchMax && !(S.rest && !S.rest.done) && S.skipTo <= S.clock) { // a restore just landed after a long absence: do not sail the gap, skip to now
          S.skipTo = S.clock + lag - CATCH_KEEP; S.skips++; S.skippedS += lag - CATCH_KEEP; S.sendNow = true;
          skipAhead(dt || KOS.DT);
          lag = (LIVE.serverNow() - LIVE.T0) / 1000 - S.clock;
        }
      }
      if (lag < 1) S.catchMax = CATCH_MAX;
      return U.clamp(Math.round(lag / KOS.DT), 0, 300);
    }
    // a reloaded page (or a resume from the title/hub banner): the server sends back the last state of this seat, and this tab may have a
    // snapshot of its own (sessionStorage, every 2 s and on pagehide). The newer of the two wins (spec E2); the snapshot also knows the
    // exact penalty turns owed and how far they got. Skip the clock to the time of that state, put the boat there and sail the gap since then.
    // The same snapshot is mirrored to localStorage: a killed app (or a new tab from the banner) has no sessionStorage, and the server's copy
    // only knows "a penalty", not how many turns. It is only used for the same seat and race (code, id, T0); KOS.MP clears it with the seat.
    const SNAP_KEY = 'kos.mp.snap';
    function saveSnap() {
      if (!LIVE || WATCH || S.holdSend || (S.rest && !S.rest.done) || S.gone) return; // never before the restore landed (the start line would overwrite it)
      if (LIVE.state === 'closed') return; // retired (leave) or the session is over: the seat and its snapshot are gone, write none back
      if (!(Number.isFinite(me.x) && Number.isFinite(me.y))) return;
      const p = me.rc.pen;
      try {
        const js = JSON.stringify({ code: LIVE.code, id: LIVE.myId, T0: LIVE.T0, ts: Math.round(Math.min(LIVE.T0 + S.clock * 1000, LIVE.serverNow())),
          x: me.x, y: me.y, hd: me.heading, sp: me.speed, hl: me.heel, vx: me.vx, vy: me.vy, cap: !!me.capsized, lg: me.rc.leg, ocs: !!me.rc.ocs,
          pen: p ? { need: p.need, acc: p.acc, dir: p.dir || 0, auto: !!p.auto } : null, served: S.penServed, fouls: S.fouls,
          fin: me.rc.finT != null ? Math.round(me.rc.finT * 1000) : null });
        try { sessionStorage.setItem(SNAP_KEY, js); } catch (e) { /* private mode */ }
        localStorage.setItem(SNAP_KEY, js);
      } catch (e) { /* private mode */ }
    }
    function readSnap() {
      const one = k => {
        try {
          const o = JSON.parse(window[k].getItem(SNAP_KEY));
          return o && o.code === LIVE.code && o.id === LIVE.myId && o.T0 === LIVE.T0 && Number.isFinite(o.ts) && Number.isFinite(o.x) && Number.isFinite(o.y) ? o : null;
        } catch (e) { return null; }
      };
      const a = one('sessionStorage'), b = one('localStorage'); // this tab's own, or the last one this phone wrote for the seat
      return a && b ? (b.ts > a.ts ? b : a) : a || b;
    }
    function dropSnap() {
      try { sessionStorage.removeItem(SNAP_KEY); } catch (e) { /* ignore */ }
      try { localStorage.removeItem(SNAP_KEY); } catch (e) { /* ignore */ }
    }
    function onRestore(m) {
      if (WATCH || S.restoreSeen || S.sentOnce) return; // a reconnect inside the same race: our own boat is the truth, no teleport
      S.restoreSeen = true;
      let st = m && m.s ? MPS.unpackState(m.s) : null;
      if (st && !st.ts) st = null;
      const sn = readSnap();
      if (sn && (!st || sn.ts >= st.ts)) {
        st = { ts: sn.ts, x: sn.x, y: sn.y, hd: sn.hd, sp: sn.sp, hl: sn.hl, vx: sn.vx, vy: sn.vy, capsized: !!sn.cap, lg: sn.lg, ocs: !!sn.ocs, penalty: !!sn.pen, snap: true };
      }
      if (!st) { S.holdSend = false; return; }
      const clock = (st.ts - LIVE.T0) / 1000;
      if (!(clock > S.clock - 0.5) || S.phase === 'finish') { S.holdSend = false; return; }
      const fin = m && Number.isFinite(m.fin) ? m.fin : sn && Number.isFinite(sn.fin) ? sn.fin : null;
      S.rest = { st, clock, done: false, fin, sn };
    }
    function applyRestore() {
      const st = S.rest.st, sn = S.rest.sn; S.rest.done = true; S.holdSend = false; S.restored = st.snap ? 'snap' : 'server';
      me.x = st.x; me.y = st.y; me.heading = st.hd; me.speed = st.sp; me.heel = st.hl; me.capsized = st.capsized;
      if (Number.isFinite(st.vx) && Number.isFinite(st.vy)) { me.vx = st.vx; me.vy = st.vy; }
      if (st.lg > 0 && st.lg < seq.length) { me.rc.started = true; me.rc.startT = S.raceT; setLeg(me, st.lg); }
      me.rc.ocs = st.ocs;
      if (sn) { S.penServed = Math.max(S.penServed, sn.served || 0); S.fouls = Math.max(S.fouls, sn.fouls || 0); }
      if (S.rest.fin == null) { // a finished boat owes nothing more (its time already carries the owed turns)
        if (sn && sn.pen && sn.pen.need > 0 && (st.snap || st.penalty)) { // the exact turns owed and the progress (the server only knows: a penalty)
          addPen(me, 0); Object.assign(me.rc.pen, { need: sn.pen.need, acc: sn.pen.acc || 0, dir: sn.pen.dir || 0, auto: !!sn.pen.auto, prevH: me.heading });
        } else if (st.penalty && !me.rc.pen) addPen(me, 1);
      }
      // a short gap (an update reload) is sailed on from the restored pose; a long absence (page closed, app killed) is NOT flown open-loop:
      // the boat stays where the others last saw it (they showed it as lost there) and only the last second is sailed
      S.catchMax = (LIVE.serverNow() - st.ts) > 4000 ? CATCH_MAX : 30; S.sendNow = true; S.restoredGapS = Math.round((LIVE.serverNow() - st.ts) / 100) / 10;
      if (S.rest.fin && me.rc.finT == null) finished(me, S.rest.fin);
      if (scene.follow) scene.follow(me);
    }
    function onStates(arr) {
      const nowS = LIVE.serverNow();
      for (const a of arr || []) {
        const s = MPS.unpackState(a);
        if (!s || s.id === LIVE.myId) continue;
        const b = byRid[s.id];
        if (b) b.buf.add(s, nowS);
      }
    }
    // pose every remote boat from its buffer, 100-150 ms behind the shared clock (spec 4.6). Our physics only animates sails and wake.
    const LOST_MS = 2000; // a boat whose newest state is older than this is shown as "mistet forbindelse" (faded, with a warning mark)
    function applyRemotes(dt) {
      const nowS = LIVE.serverNow();
      for (const b of remotes) {
        const rc = b.rc;
        const s = b.buf.view(nowS); // stamped boats: dead-reckoned to NOW from the sender's own time stamps; old clients: interpolated 100-150 ms back
        if (s) {
          // contact mode: near me the boat is drawn and judged at its dead-reckoned CURRENT position (the delayed copy is too late for contact)
          const pr = CONTACT && !S.unofficial && !b.lost ? (b.buf.stamped ? { vx: s.vx, vy: s.vy } : predictRemote(b, nowS)) : null;
          if (pr) {
            const w = pr.x === undefined ? 0 : 1 - U.smoothstep(3 * L, 4 * L, Math.hypot(pr.x - me.x, pr.y - me.y)); // 1 within 3 boat lengths, 0 beyond 4 (stamped boats are already drawn at the present)
            if (w > 0) { s.x += (pr.x - s.x) * w; s.y += (pr.y - s.y) * w; s.hd = U.wrapPi(s.hd + U.angDiff(s.hd, pr.hd) * w); s.sp += (pr.sp - s.sp) * w; }
            b.predW = w; b.pvx = pr.vx; b.pvy = pr.vy;
          } else b.predW = 0;
          // rules and contact use the dead-reckoned position; the visual easing (s.x - s.rx) is only added while drawing (spec A13)
          const rx = b.buf.stamped && s.rx !== undefined ? s.rx : s.x, ry = b.buf.stamped && s.ry !== undefined ? s.ry : s.y;
          REMOTE_CTL.spinnaker = s.spinnaker; REMOTE_CTL.hike = s.hiking ? 0.8 : 0.2; REMOTE_CTL.autoTrim = true;
          if (b.ptack) { b.tack = b.ptack; b.r13 = b.pr13; } // our physics keeps its own guess between steps (sails, wake; no tack event every frame)
          b.x = rx; b.y = ry; b.heading = s.hd; b.speed = s.sp;
          KOS.Physics.step(b, REMOTE_CTL, env, dt);
          b.ptack = b.tack; b.pr13 = b.r13;
          b.x = rx; b.y = ry; b.heading = s.hd; b.speed = s.sp; b.heel = s.hl; b.capsized = s.capsized;
          b.tack = s.port ? 'port' : 'starboard'; b.r13 = s.r13; // the rules use the sender's own tack and R13 state, never our guess (spec A1)
          b.drawDx = s.x - rx; b.drawDy = s.y - ry;
          if (pr) { b.vx = pr.vx; b.vy = pr.vy; }
          rc.ocs = s.ocs;
          if (rc.finT == null && s.lg !== rc.leg && s.lg >= 0 && s.lg < seq.length) setLeg(b, s.lg);
          if (s.penalty && !rc.pen) rc.penN = (rc.penN || 0) + 1; // penalty turns taken, for the big-screen board
          rc.pen = s.penalty ? (s.turning ? REMOTE_TURN : REMOTE_PEN) : null; // owes a turn / is taking it now (R22, rules.js keepsClear)
          b.lost = !S.unofficial && rc.finT == null && b.buf.isLost(nowS, LOST_MS); // a boat that has finished stops sending: that is not a lost connection
          b.ghost = b.lost; // a short gap (frozen, newest state < 2 s old) keeps the boat in the rules and contact lists (spec A9)
        }
        if (rc.finT != null) { const since = S.raceT - rc.finT; if (since > 22) b.hidden = true; else if (since > 14) b.ghost = true; }
        if (S.unofficial) { b.ghost = true; if (env.t - S.offAt > 3 && rc.finT == null) b.hidden = true; }
      }
    }
    // dead reckoning: the newest state plus velocity x (age + one-way latency), capped at 0.4 s. Velocity comes from the last two states.
    function predictRemote(b, nowS) {
      const it = b.buf.items, n = it.length;
      if (!n) return null;
      const last = it[n - 1], ls = last.s;
      let vx, vy, yaw = 0;
      const prev = n > 1 ? it[n - 2] : null, span = prev ? (last.t - prev.t) / 1000 : 0;
      if (prev && span >= 0.04 && span <= 0.5) {
        vx = (ls.x - prev.s.x) / span; vy = (ls.y - prev.s.y) / span;
        yaw = U.clamp(U.angDiff(prev.s.hd, ls.hd) / span, -1.4, 1.4);
      } else { const v = U.vec(ls.hd, ls.sp); vx = v.x; vy = v.y; }
      const age = U.clamp((nowS - last.t) / 1000 + Math.min(300, LIVE.rtt || 0) / 1000 + 0.05, 0, 0.4);
      return { x: ls.x + vx * age, y: ls.y + vy * age, hd: U.wrapPi(ls.hd + yaw * age), sp: ls.sp, vx, vy };
    }
    // hull contact with a remote boat: only OUR boat is bumped (it takes its share of the push and the impulse); the remote copy is put back.
    // The other client bumps its own boat when it sees the same contact, so the result is roughly symmetric.
    function bumpRemotes(rl) {
      for (const r of rl) {
        if (Math.abs(r.x - me.x) > 3 * L || Math.abs(r.y - me.y) > 3 * L) continue;
        const sv = { x: r.x, y: r.y, vx: r.vx, vy: r.vy, speed: r.speed, slip: r.slip };
        KOS.Physics.collide([me, r], null, null);
        Object.assign(r, sv);
      }
    }
    // own state at 10 Hz from an accumulator, plus an immediate frame on capsize / penalty change / finish (spec 4.4)
    function sendState(dt) {
      if (WATCH || S.unofficial) return; // from the first second of the countdown (older servers drop it until 2 s before the gun)
      if (S.holdSend) return; // a reloaded page waits for the server's copy of the last state before it says anything (else the start line would overwrite it)
      S.sendT = (S.sendT || 0) + dt;
      const key = (me.capsized ? 1 : 0) | (S.pen ? 2 : 0) | (me.rc.finT != null ? 4 : 0) | (me.tack === 'port' ? 8 : 0) | (me.r13 ? 16 : 0) | (S.pen && S.pen.turning ? 32 : 0); // a tack goes out at once
      const changed = key !== S.sendKey;
      if (S.sendT < 0.1 - 1e-6 && !changed && !S.sendNow) return;
      // never send NaN / a broken pose: the server would drop the frame (and used to count it as a strike); put the boat back where it was last fine
      if (!(Number.isFinite(me.x) && Number.isFinite(me.y) && Number.isFinite(me.heading) && Number.isFinite(me.speed) && Number.isFinite(me.heel))) {
        const g = S.lastGood; if (g) { me.x = g.x; me.y = g.y; me.heading = g.h; me.speed = 0; me.heel = 0; }
        S.nanFixes = (S.nanFixes || 0) + 1;
        return;
      }
      S.lastGood = { x: me.x, y: me.y, h: me.heading };
      S.sentOnce = true; S.sendNow = false;
      S.sendT = 0; S.sendKey = key;
      PK.x = me.x; PK.y = me.y; PK.heading = me.heading; PK.speed = me.speed; PK.heel = me.heel; PK.spinnaker = me.spinnaker; PK.capsized = me.capsized;
      PK.penalty = !!S.pen; PK.turning = !!(S.pen && S.pen.turning); PK.hiking = me.hike > 0.5; PK.tack = me.tack; PK.r13 = !!me.r13; PK.rc = me.rc;
      LIVE.send({ t: 'st', s: MPS.packState(PK, LIVE.myId, S.seq = MPS.stamp(LIVE.T0 + S.clock * 1000, S.seq)) });
    }
    // the connection has been away for 15 s: carry on on our own clock, the result shows as unofficial (spec 5.6). This is a display state
    // only (spec E1): mp.js keeps trying, and once we are back everything is official again (backOnline)
    function goOffline() {
      if (S.unofficial) return;
      lt('disconnect');
      S.unofficial = true; S.offAt = env.t; // no coach tip: the banner says it ('away'), and a coach bubble hides while the banner is up (race.css)
    }
    function backOnline() {
      if (me.rc.finT != null && !S.finAck && !WATCH && !S.gone) sendFin(); // finished while away (also within the 15 s, and a fin lost in a half-open socket)
      if (!S.unofficial || S.gone) return;
      S.unofficial = false; S.sendNow = true; S.backOnline = (S.backOnline || 0) + 1;
      for (const b of remotes) { b.hidden = false; b.ghost = false; } // applyRemotes hides the finished ones again from their own times
      if (!WATCH) { try { say(t('live.backOnline'), 4000); } catch (e) { /* optional */ } }
    }
    // our finish is only delivered once the server says so: its 'fin' for our id comes back, or a resume's 'me' carries it (finAck).
    // Until then it goes out again on every reconnect and every 3 s (the server ignores a second fin from the same seat)
    function sendFin() {
      if (WATCH || me.rc.finT == null || S.finAck) return;
      S.finSentAt = env.t;
      S.finSent = LIVE.send({ t: 'fin', ms: Math.round(me.rc.finT * 1000) }) !== false;
    }
    function finRetry() {
      if (me.rc.finT != null && !S.finAck && !S.gone && LIVE.state === 'ok' && env.t - (S.finSentAt || 0) > 3) sendFin();
    }
    // the official table arrived ('res', or the rows of a late resume after the room was gone)
    function onRes(rows) {
      toggleHostMenu(false);
      S.liveRes = Array.isArray(rows) ? rows : null;
      if (S.liveRes) dropSnap();
      if (S.liveRes && !WATCH && (S.phase === 'race' || S.phase === 'pre')) dnf();
      if (S.liveRes && WATCH) { paintWatchBoard(); showPodium(); }
    }
    function liveRows() {
      const res = S.liveRes;
      if (res && !S.unofficial) { // the server's table is the official one
        const colorOf = id => (id === LIVE.myId ? me : byRid[id] || me).colors.hull;
        return res.map(r => ({ place: r.place, name: r.name, sailNo: '', color: colorOf(r.id), timeMs: r.ms != null ? r.ms : null, est: false, dnf: r.ms == null, pts: r.place, me: r.id === LIVE.myId, ocs: false, n: res.length }));
      }
      return tableRows();
    }
    function reqComplete() { // "Næste" in a live race: wait up to 4 s for the official table, then use what we know
      if (LIVE && !S.unofficial && !S.liveRes) { S.nextReq = true; S.resT = 4; paintBoard(); } else complete();
    }
    function liveFinishTick(dt) {
      S.waitT += dt;
      if (S.nextReq && !S.liveRes) { if ((S.resT -= dt) <= 0) complete(); return; }
      if (S.liveRes && (S.nextReq || S.waitT > 3)) complete();
      else if (S.unofficial && S.waitT > 8) complete();
    }
    function completeLive() {
      const rows = liveRows(), n = rows.length;
      const mine = rows.find(r => r.me);
      const myPlace = mine ? mine.place : n;
      const timeS = me.rc.finT;
      if (S.unofficial) lt('unofficial'); else if (timeS == null) lt('dnf'); else lt('finish', myPlace + '/' + n);
      const stats = { place: myPlace + '/' + n };
      stats['race.stat.start'] = t('race.startQ.' + (S.startQ || 'late'));
      if (S.penServed) stats.penalties = S.penServed;
      if (S.fouls) stats['race.stat.fouls'] = S.fouls;
      stats.tacks = me.tacks;
      stats['race.stat.top'] = +S.topKn.toFixed(1);
      S.result = {
        stars: 0, success: true, live: true, win: myPlace <= 3, unofficial: !!S.unofficial, timeMs: Math.round(timeS * 1000), stats,
        titleKey: S.unofficial ? 'live.res.unofficial' : 'live.res.title' + (myPlace <= 3 ? myPlace : 'N'),
        msgKey: 'live.res.msg', msgVars: { place: myPlace, of: n, time: KOS.UI.fmtTime(timeS * 1000) },
        raceTable: { rows, series: S.unofficial ? t('live.res.unofficial') : null },
      };
      S.finishT = 0.6;
    }
    // ---- finish window chip + host menu (spec section 14)
    const fmtClock = x => { x = Math.max(0, Math.ceil(x)); return Math.floor(x / 60) + ':' + ('0' + (x % 60)).slice(-2); };
    function fwinLeft() { const at = LIVE && LIVE.finishAt; return at ? (at - LIVE.serverNow()) / 1000 : null; }
    let fwinEl = null, hostBtn = null, hostMenu = null;
    function paintFwin() {
      if (!fwinEl) return;
      const left = fwinLeft();
      const show = left != null && !S.done && S.phase !== 'finish' && !S.liveRes;
      fwinEl.hidden = !show;
      if (!show) return;
      const txt = t('live.fin.chip', { t: fmtClock(left) });
      if (txt !== fwinEl._t) { fwinEl.textContent = txt; fwinEl._t = txt; }
      fwinEl.classList.toggle('hot', left <= 10);
    }
    function hostRows() {
      const ord = rank();
      return ord.map(b => {
        const fin = b.rc.finT != null, it = seq[b.rc.leg - 1];
        return { b, fin, place: b.rc.place, name: b === me ? (profile.name || t('race.hud.you')) : b.name, color: b.colors.hull, rid: b.remote ? b.rid : 0, lost: !!b.lost,
          st: fin ? KOS.UI.fmtTime(Math.round(b.rc.finT * 1000)) : b.lost ? t('live.lost') : it && it.type === 'mark' ? it.m.label : t('live.watch.start') };
      });
    }
    function paintHostMenu() {
      if (!hostMenu) return;
      const esc = KOS.UI.esc, c = S.hmAsk;
      const rows = hostRows();
      const ask = c ? '<div class="hm-ask"><span>' + esc(c === 'end' ? t('live.hm.endAsk') : c === 'abort' ? t('live.hm.abortAsk') : t('live.hm.kickAsk', { name: (rows.find(r => r.rid === c.kick) || {}).name || '' })) + '</span>' +
        '<button type="button" class="btn btn-primary btn-sm" data-hm="yes">' + esc(t('live.hm.yes')) + '</button><button type="button" class="btn btn-glass btn-sm" data-hm="no">' + esc(t('live.hm.no')) + '</button></div>' : '';
      const html = '<div class="hm-head"><b>' + esc(t('live.hm.title')) + '</b><button type="button" class="icon-btn" data-hm="close" aria-label="' + esc(t('live.hm.close')) + '">×</button></div>' +
        '<div class="hm-sub">' + esc(t('live.hm.standings')) + '</div><div class="hm-list">' + rows.map(r =>
          '<div class="hm-row' + (r.fin ? ' fin' : '') + (r.lost ? ' lost' : '') + '"><b class="race-medal">' + r.place + '</b><i class="race-dot" style="background:' + esc(r.color) + '"></i><span class="hm-name">' + esc(r.name) + '</span><em>' + esc(r.st) + (r.fin ? ' ✓' : '') + '</em>' +
          (r.rid && !r.fin ? '<button type="button" class="btn btn-glass btn-sm hm-kick" data-hm="kick" data-rid="' + r.rid + '">' + esc(t('live.hm.kick')) + '</button>' : '') + '</div>').join('') + '</div>' +
        (ask || '<div class="hm-btns"><button type="button" class="btn btn-primary" data-hm="end">' + KOS.UI.iconSvg('flag') + '<span>' + esc(t('live.hm.endNow')) + '</span></button>' +
          '<button type="button" class="btn btn-glass" data-hm="abort">' + esc(t('live.hm.abort')) + '</button>' +
          '<button type="button" class="btn btn-glass' + (S.lobbyAfter ? ' on' : '') + '" data-hm="lobby" aria-pressed="' + (S.lobbyAfter ? 'true' : 'false') + '">' + esc(t('live.hm.lobbyAfter')) + (S.lobbyAfter ? ' ✓' : '') + '</button></div>');
      if (html !== hostMenu._h) { hostMenu.innerHTML = html; hostMenu._h = html; }
    }
    function toggleHostMenu(force) {
      const open = force !== undefined ? force : !hostMenu;
      if (!open) { if (hostMenu) { hostMenu.remove(); hostMenu = null; } S.hmAsk = null; return; }
      if (hostMenu || !LIVE || !LIVE.isHost) return;
      hostMenu = document.createElement('div'); hostMenu.className = 'host-menu glass' + (WATCH ? ' is-watch' : ''); hostMenu.setAttribute('role', 'dialog');
      hostMenu.addEventListener('pointerdown', e => e.stopPropagation());
      hostMenu.addEventListener('click', e => {
        const b = e.target.closest('[data-hm]'); if (!b) return;
        e.stopPropagation(); sfx('click');
        const a = b.getAttribute('data-hm');
        if (a === 'close') toggleHostMenu(false);
        else if (a === 'end' || a === 'abort') { S.hmAsk = a; paintHostMenu(); }
        else if (a === 'kick') { S.hmAsk = { kick: Number(b.getAttribute('data-rid')) }; paintHostMenu(); }
        else if (a === 'no') { S.hmAsk = null; paintHostMenu(); }
        else if (a === 'lobby') { S.lobbyAfter = !S.lobbyAfter; LIVE.hostLobby(S.lobbyAfter); paintHostMenu(); }
        else if (a === 'yes') {
          const c = S.hmAsk; S.hmAsk = null;
          if (c === 'end') { lt('host-end'); LIVE.hostEnd(); toggleHostMenu(false); }
          else if (c === 'abort') { lt('host-abort'); LIVE.hostAbort(); toggleHostMenu(false); }
          else if (c && c.kick) { lt('kick'); LIVE.kick(c.kick); paintHostMenu(); }
        }
      });
      host.layer.appendChild(hostMenu);
      S.hmT = 0; paintHostMenu();
    }
    function buildLiveExtras() {
      fwinEl = document.createElement('div'); fwinEl.className = 'race-fwin glass'; fwinEl.hidden = true; host.layer.appendChild(fwinEl);
      if (!LIVE.isHost) return;
      hostBtn = document.createElement('button'); hostBtn.type = 'button'; hostBtn.className = 'btn btn-glass btn-sm host-btn' + (WATCH ? ' is-watch' : '');
      hostBtn.innerHTML = KOS.UI.iconSvg('flag') + '<span>' + KOS.UI.esc(t('live.hm.open')) + '</span>';
      hostBtn.addEventListener('pointerdown', e => e.stopPropagation());
      hostBtn.addEventListener('click', e => { e.stopPropagation(); sfx('click'); toggleHostMenu(); });
      host.layer.appendChild(hostBtn);
      host.menuItems.push({ id: 'hostmenu', icon: 'flag', labelKey: 'live.hm.title', run: () => toggleHostMenu(true) });
    }
    function liveExtrasTick(dt) {
      paintFwin();
      if (hostMenu && ((S.hmT = (S.hmT || 0) - dt) <= 0)) { S.hmT = 0.5; paintHostMenu(); }
    }
    // rain (cfg.rain 0-2): looks only, identical for everybody; the overlay follows the quality tier and reduced motion itself
    if (LIVE && LIVE.cfg.rain > 0 && KOS.Rain) {
      const rain = KOS.Rain.create({ level: Math.min(2, Math.round(LIVE.cfg.rain)), seed: LIVE.cfg.seed, windDeg: LIVE.cfg.windDeg });
      scene.addOverlay((ctx, sc) => rain.overlay(ctx, sc), { screen: true });
    }

    // "Kun vært": no boat, no input; the course overview and a leader board (spec 5.5)
    let wCount = null, wFollow = null, wEnd = null;
    const secTxt = x => (x < 10 ? x.toFixed(1) : String(Math.round(x))) + ' s';
    function buildWatchUi() {
      wCount = document.createElement('div'); wCount.className = 'watch-count'; wCount.hidden = true; host.layer.appendChild(wCount);
      wFollow = document.createElement('button'); wFollow.type = 'button'; wFollow.className = 'btn btn-glass watch-follow';
      wFollow.addEventListener('pointerdown', e => e.stopPropagation());
      wFollow.addEventListener('click', e => { e.stopPropagation(); sfx('click'); setFollow(!S.follow); });
      host.layer.appendChild(wFollow);
      paintFollow();
    }
    function paintFollow() {
      if (!wFollow) return;
      wFollow.setAttribute('aria-pressed', S.follow ? 'true' : 'false'); wFollow.classList.toggle('on', !!S.follow);
      wFollow.innerHTML = KOS.UI.iconSvg(S.follow ? 'map' : 'eye') + '<span>' + KOS.UI.esc(t(S.follow ? 'live.watch.overview' : 'live.watch.follow')) + '</span>';
    }
    function watchZoom() { // a wider chase view than the sailor's own
      const small = Math.min(scene.w, scene.h) < 600;
      scene.setZoom(1);
      scene.setZoom(Math.sqrt(scene.w * scene.h) * (small ? 1.3 : 1) / ((70 + 8 * L) * (small ? 0.9 : 1)) / scene.baseZoom());
    }
    function setFollow(on) {
      S.follow = !!on; paintFollow();
      if (on) { scene.unfit(); watchZoom(); S.followB = null; followLeader(); } else { scene.setZoom(1); S.followB = null; fitCourse(); }
    }
    function followLeader() {
      if (!S.follow) return;
      const lead = order.find(b => b.rc.finT == null) || order[0];
      if (lead && lead !== S.followB) { const first = !S.followB; S.followB = lead; scene.target = lead; if (first) scene._snap = true; }
    }
    function paintWatchCount() {
      if (!wCount) return;
      let html = '', cls = 'watch-count';
      if (S.phase === 'pre') {
        const T = Math.max(0, Math.ceil(-S.clock));
        html = '<small>' + KOS.UI.esc(t('live.watch.startsIn')) + '</small><b>' + (T > 60 ? mmss(T) : T) + '</b>';
        if (T <= 10) cls += ' hot';
      } else if (S.phase === 'race' && S.raceT < 3) { html = '<b>' + KOS.UI.esc(t('live.go')) + '</b>'; cls += ' go'; }
      wCount.hidden = !html; wCount.className = cls;
      if (html !== wCount._h) { wCount.innerHTML = html; wCount._h = html; }
    }
    // Leader board (big screen): the skeleton is built once and the cells are updated in place (no innerHTML per tick, so nothing
    // flashes or re-animates); the order only changes when a boat is clearly ahead of the one above it (hysteresis).
    const WB = { built: false, rows: new Map(), disp: [], list: null, sub: null };
    const wbSet = (el, v) => { if (el._v !== v) { el._v = v; el.textContent = v; } };
    function wbBuild() {
      const esc = KOS.UI.esc, col = k => '<span class="c-' + k + '">' + esc(t('live.watch.col.' + k)) + '</span>';
      board.innerHTML = '<div class="rb-head">' + KOS.UI.iconSvg('flag') + '<span>' + esc(t('race.res.table')) + '</span><small class="rb-sub"></small></div>' +
        '<div class="rb-cols">' + col('pos') + col('sailor').replace('c-sailor', 'c-name') + col('gap') + col('kn') + col('mark') + col('dist') + col('pen') + '</div><div class="rb-list"></div>';
      WB.list = board.querySelector('.rb-list'); WB.sub = board.querySelector('.rb-sub');
      wbSet(WB.sub, t('live.cfg.' + P.course) + ' · ' + P.laps + ' ' + t('live.cfg.laps').toLowerCase());
      WB.built = true;
    }
    function wbRow(key, color) {
      let r = WB.rows.get(key);
      if (!r) {
        const el = document.createElement('div'); el.className = 'rb-row rb-w';
        el.innerHTML = '<b class="race-medal c-pos"></b><span class="c-name"><i class="race-dot"></i><span class="nm"></span></span><em class="c-gap"></em><em class="c-kn"></em><em class="c-mark"></em><em class="c-dist"></em><em class="c-pen"></em>';
        r = { el, dot: el.querySelector('.race-dot'), c: {} };
        for (const k of ['pos', 'nm', 'gap', 'kn', 'mark', 'dist', 'pen']) r.c[k] = el.querySelector(k === 'nm' ? '.nm' : '.c-' + k);
        WB.rows.set(key, r); WB.list.appendChild(el);
      }
      if (color && r.dot._c !== color) { r.dot._c = color; r.dot.style.background = color; }
      return r;
    }
    function wbOrder(ord) {
      const set = new Set(ord), d = WB.disp.filter(b => set.has(b));
      for (const b of ord) if (d.indexOf(b) < 0) d.push(b);
      const H = Math.max(5, 2 * L); // metres a boat has to be ahead before the rows swap
      for (let pass = 0; pass < d.length; pass++) {
        let moved = false;
        for (let i = 1; i < d.length; i++) {
          const a = d[i - 1], b = d[i], fa = a.rc.finT != null, fb = b.rc.finT != null;
          const swap = fa !== fb ? fb : fa ? b.rc.rem < a.rc.rem : b.rc.rem < a.rc.rem - H;
          if (swap) { d[i - 1] = b; d[i] = a; moved = true; }
        }
        if (!moved) break;
      }
      WB.disp = d; return d;
    }
    function paintWatchBoard() {
      if (!board) return;
      if (!WB.built) wbBuild();
      const fmtT = KOS.UI.fmtTime;
      const res = S.liveRes && !S.unofficial ? S.liveRes : null;
      const keys = [];
      if (res) {
        const win = res.find(r => r.ms != null);
        res.slice().sort((a, b) => a.place - b.place).forEach(r => {
          const b = byRid[r.id], row = wbRow('r' + r.id, (b || me).colors.hull); keys.push('r' + r.id);
          wbSet(row.c.pos, String(r.place)); wbSet(row.c.nm, r.name);
          wbSet(row.c.gap, r.ms == null ? t('live.res.dnf') : (win && r.ms !== win.ms ? '+' + secTxt((r.ms - win.ms) / 1000) : fmtT(r.ms)));
          wbSet(row.c.kn, ''); wbSet(row.c.dist, ''); wbSet(row.c.mark, r.ms != null ? '✓' : '');
          const pn = (b && b.rc.penN) || 0; wbSet(row.c.pen, pn > 1 ? '↻' + pn : pn ? '↻' : '0');
          row.el.className = 'rb-row rb-w' + (r.place <= 3 && r.ms != null ? ' pod p' + r.place : '') + (r.ms != null ? ' fin' : '');
        });
      } else {
        const ord = wbOrder(rank());
        const lead = ord[0];
        const vEst = Math.max(0.4, U.ms(KOS.Boats.optimal(cls, P.windKn, 'up').vmg) * 0.95);
        const win = ord.find(b => b.rc.finT != null);
        ord.forEach((b, i) => {
          const key = 'b' + (b.rid != null ? b.rid : b.name), row = wbRow(key, b.colors.hull); keys.push(key);
          const fin = b.rc.finT != null, it = seq[b.rc.leg];
          let gap = '';
          if (fin) gap = b === win ? fmtT(b.rc.finT * 1000) : '+' + secTxt(b.rc.finT - win.rc.finT);
          else if (b.lost) gap = t('live.lostShort');
          else if (S.phase !== 'pre') gap = b.lost ? t('live.lost') : b.rc.ocs ? 'X' : i === 0 && !win ? t('live.watch.leader') : '+' + Math.round(Math.max(0, (b.rc.rem - (win ? 0 : lead.rc.rem)) / vEst)) + ' s';
          wbSet(row.c.pos, String(i + 1)); wbSet(row.c.nm, (b.lost ? '⚠ ' : '') + b.name); wbSet(row.c.gap, gap);
          const live = !fin && !b.lost && S.phase !== 'pre';
          wbSet(row.c.kn, live ? Math.max(0, U.kn(b.speed || 0)).toFixed(1) : '');
          wbSet(row.c.mark, fin ? '✓' : it && it.type === 'mark' ? it.m.label : it && it.type === 'finish' ? t('live.watch.finish') : t('live.watch.start'));
          const dm = !fin && it && S.phase !== 'pre' ? U.dist(b, ptOf(it)) : -1;
          wbSet(row.c.dist, dm < 0 ? '' : (dm >= 100 ? Math.round(dm / 10) * 10 : Math.round(dm / 5) * 5) + ' m');
          const pn = b.rc.penN || 0; wbSet(row.c.pen, b.rc.pen ? '↻' + (pn > 1 ? pn : '') : pn > 1 ? '↻' + pn : pn ? '↻' : '0');
          const cn = 'rb-row rb-w' + (i < 3 && fin ? ' pod p' + (i + 1) : '') + (b.lost ? ' lost' : '') + (fin ? ' fin' : '') + (b.rc.pen ? ' pen' : '');
          if (row.el.className !== cn) row.el.className = cn;
          row.c.pen.classList.toggle('on', !!b.rc.pen);
        });
      }
      // DOM order follows the displayed order; only touch the DOM when it really differs
      const have = Array.prototype.map.call(WB.list.children, el => el);
      keys.forEach((k, i) => { const el = WB.rows.get(k).el; if (have[i] !== el) WB.list.insertBefore(el, WB.list.children[i] || null); });
      WB.rows.forEach((r, k) => { if (keys.indexOf(k) < 0) { r.el.remove(); WB.rows.delete(k); } });
      board.classList.toggle('rb-pre', S.phase === 'pre');
    }
    // podium + the whole table when the official result arrives; rematch keeps the room and the sailors (server 'rematch')
    function showPodium() {
      if (wEnd || !S.liveRes || S.unofficial) return;
      const esc = KOS.UI.esc, fmtT = KOS.UI.fmtTime;
      const rows = S.liveRes.slice().sort((a, b) => a.place - b.place);
      const col = id => (byRid[id] || me).colors.hull;
      const fins = rows.filter(r => r.ms != null);
      const top = fins.filter(r => r.place <= 3).slice(0, 3);
      const stepOf = r => '<div class="we-step p' + r.place + '"><i class="race-dot" style="background:' + esc(col(r.id)) + '"></i><b>' + esc(r.name) + '</b><em>' + esc(fmtT(r.ms)) + '</em><div class="we-block"><span>' + r.place + '</span></div></div>';
      const arranged = top.length >= 3 ? [top[1], top[0], top[2]] : top.length === 2 ? [top[1], top[0]] : top;
      wEnd = document.createElement('div'); wEnd.className = 'watch-end';
      wEnd.innerHTML = '<div class="we-card glass"><h1>' + esc(t('live.res.title')) + '</h1>' +
        (top.length ? '<div class="we-podium n' + arranged.length + '">' + arranged.map(stepOf).join('') + '</div>' : '') +
        '<div class="we-table">' + rows.map(r => '<div class="we-row' + (r.ms != null && r.place <= 3 ? ' pod p' + r.place : '') + '"><b class="race-medal">' + r.place + '</b><span><i class="race-dot" style="background:' + esc(col(r.id)) + '"></i>' + esc(r.name) + '</span><em>' + (r.ms != null ? esc(fmtT(r.ms)) + (fins[0] && r.ms !== fins[0].ms ? ' <small>+' + esc(secTxt((r.ms - fins[0].ms) / 1000)) + '</small>' : '') : esc(t('live.res.dnf'))) + '</em></div>').join('') + '</div>' +
        '<div class="we-btns"><button type="button" class="btn btn-primary btn-big" data-we="rematch">' + KOS.UI.iconSvg('retry') + '<span>' + esc(t('live.rematch')) + '</span></button>' +
        '<button type="button" class="btn btn-glass" data-we="leave">' + KOS.UI.iconSvg('map') + '<span>' + esc(t('live.leave')) + '</span></button></div></div>';
      wEnd.addEventListener('pointerdown', e => e.stopPropagation());
      wEnd.addEventListener('click', e => {
        const b = e.target.closest('[data-we]'); if (!b) return;
        sfx('click');
        if (b.getAttribute('data-we') === 'rematch') { if (LIVE.rematch) { lt('rematch'); LIVE.rematch(); } } else { LIVE.leave(); host.quit(); }
      });
      host.layer.appendChild(wEnd);
      if (board) board.style.display = 'none';
      if (wFollow) wFollow.style.display = 'none';
      if (S.follow) setFollow(false);
      sfx('hornLong'); setTimeout(() => { if (!destroyed) sfx('cheer', { vol: 0.6 }); }, 250);
      try { KOS.UI.confetti(); } catch (e) { /* optional */ }
    }
    function updateWatch(dt) {
      S.introT += dt;
      const n = S.unofficial ? 1 : liveSteps(dt);
      for (let i = 0; i < n; i++) simStep(dt);
      applyRemotes(dt); netDiagTick(dt);
      for (const b of remotes) b.tag = (b.lost ? '⚠ ' : '') + (S.phase !== 'pre' ? b.rc.place + ' · ' : '') + b.name + (b.rc.pen ? ' ↻' : '');
      S.hudT -= dt;
      if (S.hudT <= 0) {
        S.hudT = 0.1;
        hud.update({ wind: { dir: wind.dir, speed: wind.speed }, timer: (S.phase === 'pre' ? -S.clock : S.raceT) * 1000 });
        paintPanel(); paintWatchCount();
      }
      liveExtrasTick(dt);
      followLeader();
      S.boardT -= dt;
      if (S.boardT <= 0) { S.boardT = 0.5; paintWatchBoard(); }
      if ((S.ambT -= dt) <= 0) { S.ambT = 0.5; ambient(); }
    }
    if (LIVE) {
      buildLiveExtras();
      liveOffs.push(LIVE.on('fwin', () => { paintFwin(); }));
      liveOffs.push(LIVE.on('states', onStates));
      if (S.flog) liveOffs.push(LIVE.on('foul', onFoulMsg));
      liveOffs.push(LIVE.on('fin', m => { if (m && m.id === LIVE.myId) S.finAck = true; const b = m && byRid[m.id]; if (b && b.rc.finT == null && Number.isFinite(m.ms)) finished(b, m.ms); }));
      liveOffs.push(LIVE.on('res', onRes));
      // spec E1: never a final offline while the seat lives. 15 s away = unofficial (reversible) + "vi prøver stadig"; back = official again
      liveOffs.push(LIVE.on('reconnecting', () => { if (!S.gone) paintBanner(S.unofficial ? 'away' : 'retry'); }));
      liveOffs.push(LIVE.on('away', () => { if (S.gone) return; goOffline(); paintBanner('away'); }));
      liveOffs.push(LIVE.on('reconnected', () => { paintBanner(''); backOnline(); S.sendNow = true; S.reconnected = (S.reconnected || 0) + 1; })); // my own boat is the truth: no teleport, just say where I am at once
      liveOffs.push(LIVE.on('gone', e => { // the race ended while we were away (nocode): its official table if anybody has it, else a kind word
        S.gone = true;
        if (e && Array.isArray(e.rows) && e.rows.length) { S.unofficial = false; paintBanner(''); onRes(e.rows); } else { goOffline(); paintBanner('gone'); }
      }));
      liveOffs.push(LIVE.on('replaced', () => { S.gone = true; goOffline(); paintBanner('replaced'); })); // 4409: the race is open in another window
      liveOffs.push(LIVE.on('restore', m => { if (m && Number.isFinite(m.fin)) S.finAck = true; onRestore(m); })); // the server has our finish
      if (LIVE.restore && Number.isFinite(LIVE.restore.fin)) S.finAck = true;
      if (LIVE.resumed && !WATCH) { // a reloaded page: wait (max 1.5 s) for the restore message before the first state goes out
        S.holdSend = true;
        setTimeout(() => { S.holdSend = false; }, 1500);
        if (LIVE.restore) onRestore(LIVE.restore);
      }
      liveOffs.push(LIVE.on('offline', () => { goOffline(); paintBanner(''); }));
    }

    function simStep(dt) {
      env.t += dt;
      S.clock += dt;
      wind.update(dt);
      if (!LIVE && (S.windT = (S.windT || 0) + dt) > 2) { S.windT = 0; wind.recenter(me.x, me.y); } // live: the wind field must stay identical on every client
      if (S.phase === 'pre') signals();
      if (S.phase !== 'pre') S.raceT += dt;
      if (WATCH) { if ((S.rankT -= dt) <= 0) { S.rankT = 0.25; order = rank(); } return; }
      if (S.xT > 0 && (S.xT -= dt) <= 0) S.flags.X = false;
      if (S.flags.X && boats.every(b => !b.rc.ocs)) { S.xT = Math.min(S.xT, 3); }
      const pre = boats.map(b => ({ x: b.x, y: b.y }));
      const live = boats.filter(b => !b.ghost && !b.hidden && !b.remote);
      // contact mode (host setting): the other players take part in the rules and bump us; without it they stay ghosts
      const rl = CONTACT ? remotes.filter(b => !b.ghost && !b.hidden && !b.lost) : null;
      const ruled = rl ? live.concat(rl) : live;
      // player controls
      controls = KOS.Input.toControls(ctrl.state, me, controls, dt);
      if (assist === 'easy') controls.autoHike = true;
      aids.apply(controls);
      if (autopilot) Object.assign(controls, autopilot.think(env, autoPlan(), live));
      if (S.phase === 'finish') { controls.trimBias = 0.4; }
      if (S.pen && (S.pen.auto || autopilot)) penControls(me, controls);
      KOS.Physics.step(me, controls, env, dt);
      // AI
      for (const b of ai) {
        if (b.hidden) continue;
        if (b.rc.finT != null && S.raceT - b.rc.finT > 14) { b.ghost = true; if (S.raceT - b.rc.finT > 22) b.hidden = true; }
        let c = b.helm.think(env, b.rc.finT != null ? parkPlan : b.plan, live);
        if (b.rc.finT != null && U.dist(b, park) < 18) { c.trimBias = 1; c.rudder = 0; c.spinnaker = false; }
        if (b.rc.pen) c = penControls(b, c);
        KOS.Physics.step(b, c, env, dt);
      }
      for (const b of ruled) { b.cvx = b.vx; b.cvy = b.vy; } // closing speed for onFoul, before the bump changes it (spec A8)
      const hits = KOS.Physics.collide(live, venue, collMarks) || [];
      if (rl) bumpRemotes(rl);
      // an AI boat pinned against a mark / the committee boat with no speed (no steerage) pushes off by hand,
      // like a real sailor, instead of grinding on it for half a minute
      for (const h of hits) {
        if (h.type !== 'mark') continue;
        const b = h.a && h.a.helm ? h.a : h.b && h.b.helm ? h.b : null;
        const m = b === h.a ? h.b : h.a;
        if (!b || !m || b.hidden || b.speed > 0.35) continue;
        b.rc.stuckT = (b.rc.stuckT || 0) + dt;
        if (b.rc.stuckT < 0.8) continue;
        const away = U.bearing(m, b);
        const e = U.angDiff(b.heading, away);
        b.heading = U.wrapPi(b.heading + Math.sign(e) * Math.min(Math.abs(e), 1.1 * dt));
        b.x += Math.sin(away) * 0.5 * dt; b.y -= Math.cos(away) * 0.5 * dt;
      }
      for (const b of ai) if (b.rc.stuckT && b.speed > 0.6) b.rc.stuckT = 0;
      boats.forEach((b, i) => { if (b.remote) return; track(b, pre[i].x, pre[i].y); if (b.rc.pen) penStep(b, dt); });
      // RRS 22.1: an OCS boat keeps clear only while it sails back towards the pre-start side (rules.js keepsClear reads rc.ret)
      for (const b of ruled) if (b.rc.ocs) { const vn = b.vx * nrm.x + b.vy * nrm.y; b.rc.ret = vn < -0.05 || (vn <= 0.05 && U.vec(b.heading).x * nrm.x + U.vec(b.heading).y * nrm.y < 0); }
      // the committee boats are marks too (mark-room at the finish, RRS 18); start: true keeps the start line's off before the start,
      // nextMarkIds gives them only to boats that are finishing, and onFoul ignores touching them
      const fouls = monitor.update(ruled, wind, collMarks, dt) || [];
      for (const f of fouls) onFoul(f);
      while (S.foulQ && S.foulQ.length && S.foulQ[0].at <= env.t) applyFoulMsg(S.foulQ.shift().m);
      while (S.selfQ && S.selfQ.length && S.selfQ[0].at <= env.t) settleSelf(S.selfQ.shift());
      if ((S.rankT -= dt) <= 0) { S.rankT = 0.25; order = rank(); placeFeedback(); }
    }

    function update(dt) {
      if (destroyed) return;
      if (introCard) return; // the sim waits for the "Sejl!" button
      if (WATCH) { updateWatch(dt); return; }
      S.introT += dt;
      if (S.introT > 3.2 && S.introT - dt <= 3.2) { scene.fixedZoom = null; scene.follow(me); applyZoom(); }
      // live: the shared clock decides how many steps are due; offline (unofficial) real time, never the AI race's fast finish (the clock
      // would run ahead of the shared one: a snapshot from it could never be restored, and with it the finish)
      const n = LIVE ? (S.unofficial ? 1 : liveSteps(dt)) : S.ff ? 5 : S.phase === 'finish' ? 4 : 1;
      for (let i = 0; i < n; i++) simStep(dt);
      if (LIVE) { applyRemotes(dt); sendState(dt); finRetry(); }
      if (controls.autoTrim) ctrl.setSheet(me.sheet);
      aids.tick(dt * n, S.phase === 'race');
      if (assist === 'easy') scene.showNoGo = Math.abs(me.twa) < cls.noGo + 0.12 || me.inIrons;
      if (S.phase === 'race') raceFeedback(dt);
      if (S.phase === 'finish') {
        if (!LIVE) S.waitT += dt * n;
        S.boardT -= dt;
        if (S.boardT <= 0) { S.boardT = 0.3; paintBoard(); }
        if (LIVE) liveFinishTick(dt);
        else { const allIn = boats.every(b => b.rc.finT != null); if ((allIn && S.waitT > 3) || S.waitT > 45) complete(); }
      }
      if (!LIVE && S.phase === 'race' && S.fin.length === ai.length && !S.dnfT) S.dnfT = S.raceT;
      if (LIVE ? (S.unofficial && S.phase === 'race' && S.raceT > LIVE.cfg.maxS) : (S.phase === 'race' && ((S.dnfT && S.raceT - S.dnfT > (assist === 'easy' ? 240 : 150)) || S.raceT > P.targetS * 6))) dnf();
      if (S.finishT > 0) { S.finishT -= dt; if (S.finishT <= 0 && S.result) host.finish(S.result); }
      if (LIVE) { liveExtrasTick(dt); netDiagTick(dt); if ((S.snapT = (S.snapT || 0) - dt) <= 0) { S.snapT = 2; saveSnap(); } } // a reload puts the boat back here (spec E2)
      hudTick(dt);
    }

    function placeFeedback() {
      if (S.phase !== 'race' || !me.rc.started) return;
      const p = me.rc.place;
      if (S.lastPlace && p < S.lastPlace && S.raceT > 8) {
        const k = S.lastPlace - p;
        floatText(t('race.fx.up', { n: k }), '#3ee08f'); sfx('pop', { pitch: 1.1 + Math.min(0.4, (boats.length - p) * 0.04) });
      }
      S.lastPlace = p; S.place = p;
    }

    // ---- personal off-course trainer (live races only; local, nothing is sent). Reuses the coach bubble and the target arrow.
    // Let: quick and simple; Normal: rarer; Pro: only when really lost, and very rarely.
    const LOST = { away: 0, far: 0, irons: 0, last: -999, n: 0, until: 0, kind: '', log: [] };
    const LOST_CFG = assist === 'easy' ? { thr: 8, gap: 20, max: 99, ironsT: 6, startT: 25 } : assist === 'normal' ? { thr: 14, gap: 50, max: 6, ironsT: 12, startT: 40 } : { thr: 25, gap: 150, max: 2, ironsT: 0, startT: 70 };
    const ctrC = { x: (cb.x0 + cb.x1) / 2, y: (cb.y0 + cb.y1) / 2 }, farR = Math.hypot(cb.x1 - cb.x0, cb.y1 - cb.y0) / 2 + 140;
    function lostTick(dt) {
      const tg = currentTarget();
      if (!LIVE || WATCH || S.done || !tg || me.capsized || S.pen || S.phase !== 'race') { LOST.away = LOST.far = LOST.irons = 0; return; }
      const it = seq[me.rc.leg], d = U.dist(me, tg), v = U.vec(me.heading, me.speed || 0);
      const vmg = d > 1 ? (v.x * (tg.x - me.x) + v.y * (tg.y - me.y)) / d : 0;
      const grow = (k, on) => { LOST[k] = on ? LOST[k] + dt : Math.max(0, LOST[k] - 2 * dt); };
      grow('away', it.type !== 'start' && vmg < -0.3 && me.speed > 0.6 && d > 3 * L + 15); // sailing away from the next mark
      grow('far', U.dist(me, ctrC) > farR); // far outside the course area
      LOST.irons = me.inIrons && S.raceT > 3 ? LOST.irons + dt : 0;
      let kind = '';
      if (LOST.far > LOST_CFG.thr) kind = 'lostFar';
      else if (LOST.away > LOST_CFG.thr) kind = 'lostAway';
      else if (LOST_CFG.ironsT && LOST.irons > LOST_CFG.ironsT) kind = 'lostIrons';
      else if (!me.rc.started && !me.rc.ocs && S.raceT > LOST_CFG.startT) kind = 'lostStart';
      if (!kind || LOST.n >= LOST_CFG.max || env.t - LOST.last < LOST_CFG.gap) return;
      LOST.last = env.t; LOST.n++; LOST.until = env.t + 7; LOST.kind = kind; LOST.log.push(kind);
      LOST.away = LOST.far = LOST.irons = 0;
      say(t('race.tip.' + kind), 6500); sfx('pop', { vol: 0.5 });
    }
    function drawLostArrow(ctx, sc) {
      if (env.t >= LOST.until || S.phase === 'finish') return;
      const tg = currentTarget(); if (!tg) return;
      const p = sc.worldToScreen(me.x, me.y), q = sc.worldToScreen(tg.x, tg.y);
      const ang = Math.atan2(q.y - p.y, q.x - p.x), r0 = 66 * (1 + 0.16 * Math.sin(sc.t * 7));
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(ang);
      ctx.fillStyle = 'rgba(255,154,61,0.96)'; ctx.strokeStyle = 'rgba(13,19,33,0.85)'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(r0 + 32, 0); ctx.lineTo(r0 + 6, -21); ctx.lineTo(r0 + 6, -8); ctx.lineTo(r0 - 28, -8); ctx.lineTo(r0 - 28, 8); ctx.lineTo(r0 + 6, 8); ctx.lineTo(r0 + 6, 21); ctx.closePath();
      ctx.stroke(); ctx.fill(); ctx.restore();
    }
    if (LIVE && !WATCH) scene.addOverlay(drawLostArrow, { screen: true });

    function raceFeedback(dt) {
      lostTick(dt);
      const kn = U.kn(Math.abs(me.speed)); if (kn > S.topKn) S.topKn = kn;
      // gusts
      const base = wind.base ? wind.base.speed : P.windKn;
      if (cls.keel && !controls.autoHike && me.tws > 10 && Math.abs(me.heel) > U.rad(cls.optHeel + 3) && me.hike < 0.3 && S.raceT > 10) tip('rail');
      const gusty = me.tws > base * 1.18;
      if (gusty && !S.gustOn) { S.gustOn = true; sfx('whoosh', { vol: 0.35 }); floatText(t('race.fx.gust'), '#9fe7ff'); if (S.raceT > 15) tip('gust'); }
      else if (!gusty && me.tws < base * 1.08) S.gustOn = false;
      // shifts (only meaningful upwind): lift = wind frees you, header = you have to bear away
      S.shiftT -= dt;
      const lk = legKind(me.rc.leg);
      if (S.shiftT <= 0) {
        S.shiftT = 1;
        const w = wind.at(me.x, me.y).dir;
        if (S.shiftRef == null || lk !== 'beat') S.shiftRef = w;
        const d = U.wrapPi(w - S.shiftRef);
        if (Math.abs(d) > U.rad(6) && lk === 'beat' && !me.inIrons) {
          const lift = (me.tack === 'starboard') === (d > 0);
          floatText(t(lift ? 'race.fx.lift' : 'race.fx.header'), lift ? '#3ee08f' : '#ff9a3d');
          if (assist !== 'pro' && S.raceT > 20) tip(lift ? 'lift' : 'header');
          S.shiftRef = w;
        } else S.shiftRef = U.angLerp(S.shiftRef, w, 0.05);
      }
      if (S.pen && S.pen.T > 14 && !S.pen.auto) tip('penLeft');
      // sailed round the end of the line instead of across it
      if (!me.rc.started && !me.rc.ocs && sOf(me.x, me.y) > 2 * L) { S.missT = (S.missT || 0) + dt; if (S.missT > 5) { S.missT = -20; tip('missLine', true); } }
      const nx = seq[me.rc.leg];
      if (nx && nx.type === 'mark' && U.dist(me, nx.m) < zoneR * 3 && assist !== 'pro') tip('zone');
    }

    function currentTarget() {
      const rc = me.rc, it = seq[rc.leg];
      if (!it || rc.finT != null) return null;
      if (it.type === 'start') return { x: mid.x, y: mid.y, color: rc.ocs ? '#ff4d5e' : '#ffffff', label: t('race.leg.start') };
      if (it.type === 'finish') return { x: FL.mid.x, y: FL.mid.y, color: '#49c6f2', label: t('race.leg.finish') };
      return { x: it.m.x, y: it.m.y, color: '#ff9a3d', label: it.m.label, mark: it.m };
    }

    function hudTick(dt) {
      S.hudT -= dt; S.ambT -= dt;
      if (S.hudT <= 0) {
        S.hudT = 0.1;
        const nb = boats.length;
        hud.update({
          wind: { dir: me.windDir || wind.dir, speed: me.tws || wind.speed, ref: wind.speed }, speed: U.kn(Math.abs(me.speed)),
          timer: S.phase === 'pre' ? -S.clock * 1000 : (me.rc.finT != null ? me.rc.finT : S.raceT) * 1000,
          place: S.phase === 'pre' || !me.rc.started ? { place: '–', of: nb } : { place: me.rc.place, of: nb },
        });
        paintPanel();
        // laylines + path hint
        const tg = currentTarget(), lk = legKind(me.rc.leg);
        const beat = (lk === 'beat' || (lk === 'start' && S.phase !== 'pre')) && tg;
        scene.showLaylines = !!(S.laylines && beat && S.phase !== 'finish');
        scene.laylineTarget = beat ? (tg.mark || FL.mid) : null;
        const wantPath = assist === 'easy' && tg && !beat && S.phase !== 'pre';
        const has = scene.lines.indexOf(pathLine) >= 0;
        if (wantPath) { pathLine.a.x = me.x; pathLine.a.y = me.y; pathLine.b.x = tg.x; pathLine.b.y = tg.y; if (!has) scene.lines.push(pathLine); }
        else if (has) scene.lines.splice(scene.lines.indexOf(pathLine), 1);
        scene.lines[0].kind = !FL.sep && seq[me.rc.leg] && seq[me.rc.leg].type === 'finish' ? 'finish' : 'start';
        // AI tags: place + name, red X when over early, ↻ in a penalty turn
        for (const b of LIVE ? remotes : ai) {
          b.tag = (b.lost ? '⚠ ' : '') + (S.phase !== 'pre' ? b.rc.place + ' · ' : '') + (b.short || b.name) + (b.rc.pen ? ' ↻' : '');
          b.tagColor = b.rc.ocs ? 'rgba(232,50,60,0.85)' : b.rc.finT != null ? 'rgba(24,169,87,0.8)' : b.lost ? 'rgba(120,130,150,0.85)' : null;
        }
        if (!controls.autoTrim) ctrl.setIdealSheet(me.inIrons ? null : KOS.Physics.idealSheet(me), 0.07);
        else ctrl.setIdealSheet(null);
      }
      if (S.ambT <= 0) { S.ambT = 0.5; ambient(); }
    }
    function ambient() {
      try { KOS.Audio.ambient({ wind: me.tws || P.windKn, waves: U.clamp(0.3 + (me.tws || P.windKn) / 20 + Math.abs(me.speed) / 12, 0, 1), harbor: P.venue === 'bay' ? 0.25 : 0 }); } catch (e) { /* optional */ }
    }

    // ---------------------------------------------------------------- the HUD flag / standings panel
    function paintPanel() {
      const esc = KOS.UI.esc;
      let html;
      if (WATCH && S.phase !== 'pre') { panel.style.display = 'none'; return; }
      if (S.phase === 'pre') {
        const T = -S.clock;
        const steps = [['warn', SQ.warn], ['prep', SQ.prep], ['one', SQ.one], ['go', 0]];
        const flags = [];
        if (S.flags.cls) flags.push('<span class="rp-flag up">' + flagSvg('cls', clsId) + '<i>' + esc(t('race.flag.cls')) + '</i></span>');
        if (S.flags.P) flags.push('<span class="rp-flag up">' + flagSvg('P') + '<i>' + esc(t('race.flag.P')) + '</i></span>');
        if (!flags.length) flags.push('<span class="rp-flag off">' + flagSvg('cls', clsId) + '<i>' + esc(t('race.flag.cls')) + '</i></span>');
        // built once per flag change; clock and steps update in place so the flags don't re-animate every second
        const key = 'pre|' + S.flags.cls + '|' + S.flags.P;
        if (panel.dataset.pk !== key) {
          panel.dataset.pk = key; paintPanel.last = null;
          panel.innerHTML = '<div class="rp-head"><span>' + esc(t('race.hud.toStart')) + '</span><b class="rp-clock"></b></div>' +
            '<div class="rp-flags">' + flags.join('') + '</div><div class="rp-steps">' + steps.map(s => '<span class="' + (s[0] === 'go' ? 'go' : '') + '" data-s="' + s[1] + '">' + esc(t('race.seq.' + s[0])) + '</span>').join('') + '</div>';
        }
        const ck = panel.querySelector('.rp-clock');
        if (ck) { const txt = mmss(T); if (ck.textContent !== txt) ck.textContent = txt; ck.classList.toggle('hot', T <= 10); }
        panel.querySelectorAll('.rp-steps span').forEach(el => el.classList.toggle('on', T <= +el.dataset.s));
        return;
      } else {
        const lk = legKind(me.rc.leg);
        const legN = Math.min(me.rc.leg, seq.length - 1), legT = seq.length - 1;
        const rows = [];
        const top = order.slice(0, Math.min(order.length, 4));
        if (top.indexOf(me) < 0) top.push(me);
        top.forEach(b => {
          rows.push('<div class="rp-row' + (b === me ? ' me' : '') + (b.rc.finT != null ? ' fin' : '') + '"><b>' + b.rc.place + '</b><i class="race-dot" style="background:' + esc(b.colors.hull) + '"></i><span>' +
            esc(b === me ? t('race.hud.you') : (b.short || b.name)) + '</span>' + (b.rc.ocs ? '<em class="race-x">X</em>' : b.rc.pen ? '<em class="race-pen">↻</em>' : b.rc.finT != null ? '<em class="race-ok">✓</em>' : '') + '</div>');
        });
        let pen = '';
        if (S.pen) {
          const fr = U.clamp(Math.abs(S.pen.acc) / S.pen.need, 0, 1);
          pen = '<div class="rp-pen"><span>' + esc(t('race.pen.progress')) + ' ' + Math.round(Math.abs(S.pen.acc) * 180 / Math.PI) + '°/' + Math.round(S.pen.need * 180 / Math.PI) + '°</span><i><b style="width:' + Math.round(fr * 100) + '%"></b></i></div>';
        }
        // lap counter (multi-lap courses): a lap ends at the leeward mark (W-L) / the last triangle mark
        let lapTxt = '';
        if (P.laps > 1 && me.rc.finT == null) {
          const lapMark = P.course === 'tri' ? m3 : m2;
          let n = 1;
          for (let i = 1; i < me.rc.leg; i++) if (seq[i].type === 'mark' && seq[i].m === lapMark) n++;
          lapTxt = '<div class="rp-lap">' + esc(t('race.hud.lap', { n: Math.min(n, P.laps), of: P.laps })) + '</div>';
        }
        // wind shift against the course axis: + = veered (clockwise). On a beat it is a lift or a header for your tack.
        let shiftTxt = '';
        if (me.rc.finT == null) {
          const d = U.wrapPi(wind.at(me.x, me.y).dir - wd), deg = Math.round(d * 180 / Math.PI);
          let cls2 = '', word = '';
          if (Math.abs(deg) >= 3 && lk === 'beat') {
            const lift = (me.tack === 'starboard') === (d > 0);
            cls2 = lift ? ' lift' : ' header'; word = ' · ' + t(lift ? 'race.hud.lift' : 'race.hud.header');
          }
          shiftTxt = '<div class="rp-shift' + cls2 + '"><span>' + esc(t('race.hud.shift')) + '</span><b>' + (deg > 0 ? '↻ ' : deg < 0 ? '↺ ' : '') + Math.abs(deg) + '°' + esc(word) + '</b></div>';
        }
        html = (S.flags.X ? '<div class="rp-flags x"><span class="rp-flag up">' + flagSvg('X') + '<i>' + esc(t('race.flag.X')) + '</i></span></div>' : '') +
          '<div class="rp-head"><span>' + esc(t('race.hud.leg')) + ' ' + (me.rc.finT != null ? '' : legN + '/' + legT) + '</span><b class="rp-leg ' + lk + '">' + esc(t('race.leg.' + (me.rc.finT != null ? 'done' : lk))) + '</b></div>' +
          lapTxt + shiftTxt + pen + '<div class="rp-list">' + rows.join('') + '</div>';
      }
      if (html !== paintPanel.last) { panel.innerHTML = html; paintPanel.last = html; delete panel.dataset.pk; }
    }

    // ---------------------------------------------------------------- finish board (live, while the rest finish)
    // Once I am in, the screen goes calm (css .race-done): the sailing controls, the HUD strip and the leg panel give way, the water is
    // dimmed, and this board is the one thing to read: my place and time, one line about who is still out (and the finish window),
    // then every boat, with a live leg / distance for those still sailing. Presentation only: timing and results are unchanged.
    let dim = null;
    function buildBoard() {
      if (board) return;
      dim = document.createElement('div');
      dim.className = 'race-dim';
      host.layer.appendChild(dim);
      board = document.createElement('div');
      board.className = 'race-board glass' + (LIVE && LIVE.isHost ? ' rb-host' : '');
      board.setAttribute('role', 'status');
      board.innerHTML = '<div class="rb-me"></div><div class="rb-wrap"><div class="rb-list"></div><span class="rb-more" aria-hidden="true"></span></div><div class="rb-foot"></div>';
      host.layer.appendChild(board);
      board.addEventListener('click', e => { if (e.target.closest('[data-act="next"]')) { sfx('click'); reqComplete(); } });
      BD.me = board.querySelector('.rb-me'); BD.list = board.querySelector('.rb-list'); BD.foot = board.querySelector('.rb-foot'); BD.wrap = board.querySelector('.rb-wrap');
      BD.list.addEventListener('scroll', boardScrollHint, { passive: true });
      setTimeout(() => { if (board) board.classList.add('rb-settled'); }, 1400); // rows slide in once; later repaints do not replay it
      if (scene) scene.showWindArrow = false; // the wind tag by the boat would read through the dimmed water
      paintBoard();
    }
    const BD = { me: null, list: null, foot: null, wrap: null, last: {} };
    function boardSet(k, el, html) { if (BD.last[k] !== html) { el.innerHTML = html; BD.last[k] = html; return true; } return false; }
    function boardScrollHint() { // the list scrolls inside the board: a fade + "scroll for more" while there is more below
      const l = BD.list; if (!l) return;
      BD.wrap.classList.toggle('rb-scroll', l.scrollHeight - l.clientHeight - l.scrollTop > 4);
    }
    function sailStatus(b) { // a boat still out there: which leg and how far to the finish (cheap: rank() keeps rc.rem up to date)
      if (b.lost) return t('live.lostShort');
      const leg = b.rc.leg || 0;
      if (leg < 1) return t('race.fin.start');
      return t('race.fin.sail', { leg: Math.min(leg, seq.length - 1), of: seq.length - 1, m: Math.max(0, Math.round((b.rc.rem || 0) / 10) * 10) });
    }
    function paintBoard() {
      if (!board) return;
      const esc = KOS.UI.esc;
      const rows = tableRows(), ord = rank();
      const mine = rows.find(r => r.me), waiting = rows.filter(r => r.timeMs == null || r.est).length, left = fwinLeft();
      const head = KOS.UI.iconSvg('flag') + '<b>' + esc(mine && mine.timeMs != null && !mine.est ? t('race.fin.you', { place: mine.place, time: KOS.UI.fmtTime(mine.timeMs) }) : t('race.res.table')) + '</b>' +
        '<div class="rb-line"><span>' + esc(waiting ? t(waiting === 1 ? 'race.fin.wait1' : 'race.fin.waitN', { n: waiting }) : t(LIVE ? 'live.fin.allIn' : 'race.fin.allIn')) + '</span>' +
        (left != null && waiting ? '<span class="rb-win' + (left <= 10 ? ' hot' : '') + '">' + esc(t('live.fin.window', { t: fmtClock(left) })) + '</span>' : '') + '</div>';
      boardSet('me', BD.me, head);
      const list = rows.map((r, i) => {
        const b = ord[i], out = r.timeMs == null || r.est;
        return '<div class="rb-row' + (r.me ? ' me' : '') + (out ? ' out' : '') + (b && b.lost ? ' lost' : '') + (r.place <= 3 && !out ? ' pod p' + r.place : '') + '"><b class="race-medal">' + r.place + '</b><i class="race-dot" style="background:' + esc(r.color) + '"></i><span>' + esc(r.name) + '</span><em>' +
          (out ? '<small>' + esc(b ? sailStatus(b) : t('race.res.still')) + '</small>' : esc(KOS.UI.fmtTime(r.timeMs))) + '</em></div>';
      }).join('');
      if (boardSet('list', BD.list, list)) boardScrollHint();
      boardSet('foot', BD.foot, LIVE && !S.unofficial ? '' : '<button type="button" class="btn btn-primary rb-next" data-act="next"><span>' + esc(t(S.nextReq ? 'live.res.wait' : 'race.btn.next')) + '</span>' + KOS.UI.iconSvg('next') + '</button>');
      board.querySelector('.rb-more').textContent = t('race.fin.more');
    }
    function tableRows() {
      const ord = rank();
      const n = boats.length;
      return ord.map((b, i) => {
        const fin = b.rc.finT != null;
        let timeMs = fin ? Math.round(b.rc.finT * 1000) : null, est = false;
        if (!fin && S.done && !LIVE) { // estimate from the distance still to sail
          const v = Math.max(0.4, U.ms(KOS.Boats.optimal(cls, P.windKn, 'up').vmg) * 0.95);
          timeMs = Math.round((S.raceT + Math.max(0, b.rc.rem) / v) * 1000); est = true;
        }
        const place = i + 1;
        return { place, name: b === me ? (profile.name || t('race.hud.you')) : b.name, sailNo: b.sailNo, color: b.colors.hull, timeMs, est, pts: place, me: b === me, ocs: false, n, dnf: !!LIVE && !fin && S.done };
      });
    }

    // ---------------------------------------------------------------- results
    function complete() {
      if (S.done) return;
      S.done = true;
      if (LIVE) { completeLive(); return; }
      const place = me.rc.place || S.fin.indexOf(me) + 1;
      const n = boats.length;
      const owed = S.pen ? Math.ceil((S.pen.need - Math.abs(S.pen.acc)) / TAU - 0.01) : 0;
      const rows = tableRows();
      // unserved penalty turns cost places: +20 s per turn on your time
      let myPlace = place, timeS = me.rc.finT;
      if (owed > 0) {
        timeS += owed * 20;
        const mine = rows.find(r => r.me);
        mine.timeMs = Math.round(timeS * 1000);
        rows.sort((a, b) => (a.timeMs == null ? 1e12 : a.timeMs) - (b.timeMs == null ? 1e12 : b.timeMs));
        rows.forEach((r, i) => { r.place = i + 1; r.pts = i + 1; });
        myPlace = mine.place;
      }
      const stars = starsForPlace(myPlace, n, assist);
      // series (low point): keep the best score per race
      let series = null, seriesPts = null;
      try {
        const key = 'race.series.' + P.series;
        const sv = KOS.Storage.get(key, {}) || {};
        if (sv[activity.id] == null || myPlace < sv[activity.id]) sv[activity.id] = myPlace;
        KOS.Storage.set(key, sv);
        const ids = Object.keys(sv);
        seriesPts = ids.reduce((a, k) => a + sv[k], 0);
        series = t('race.res.series', { pts: seriesPts, n: ids.length, of: P.races });
      } catch (e) { /* storage optional */ }
      const stats = { place: myPlace + '/' + n };
      if (seriesPts != null) stats['race.stat.series'] = seriesPts;
      stats['race.stat.start'] = t('race.startQ.' + (S.startQ || 'late'));
      if (S.penServed || owed) stats.penalties = S.penServed + (owed ? ' (+' + owed * 20 + ' s)' : '');
      if (S.fouls) stats['race.stat.fouls'] = S.fouls;
      stats.tacks = me.tacks;
      stats['race.stat.top'] = +S.topKn.toFixed(1);
      S.result = {
        stars, success: true, timeMs: Math.round(timeS * 1000),
        score: Math.max(100, Math.round((n - myPlace + 1) / n * 2000 + (S.startQ === 'perfect' ? 250 : S.startQ === 'good' ? 120 : 0) - S.fouls * 50)),
        stats,
        titleKey: myPlace === 1 ? 'race.res.title1' : myPlace === 2 ? 'race.res.title2' : myPlace === 3 ? 'race.res.title3' : 'race.res.titleN',
        msgKey: 'race.res.msg', msgVars: { place: myPlace, of: n, time: KOS.UI.fmtTime(timeS * 1000) },
        raceTable: { rows, series },
      };
      if (owed) say(t('race.pen.timePen', { n: owed * 20 }), 3000);
      S.finishT = 0.6;
    }
    function dnf() {
      if (S.done) return;
      S.done = true; S.phase = 'finish';
      S.result = { stars: 0, success: false, timeMs: Math.round(S.raceT * 1000), score: 0, stats: { tacks: me.tacks, gybes: me.gybes }, titleKey: 'race.res.dnfTitle', msgKey: 'race.res.dnf', raceTable: { rows: tableRows(), series: null } };
      if (LIVE) lt(S.unofficial ? 'unofficial' : 'dnf');
      if (LIVE) Object.assign(S.result, { live: true, win: false, msgKey: 'live.res.dnfMsg', titleKey: S.unofficial ? 'live.res.unofficial' : 'race.res.dnfTitle', unofficial: !!S.unofficial, raceTable: { rows: liveRows(), series: null } });
      S.finishT = 0.8;
    }

    // ==================================================================== drawing
    function committeeFlags() {
      const fl = [];
      if (!FL.sep && !WATCH && me.rc.leg === seq.length - 1 && me.rc.finT == null && S.phase !== 'pre') return ['#0b5fd0']; // the finish line has blue flags
      if (S.flags.cls) fl.push((CLASS_FLAG[clsId] || CLASS_FLAG.opti).bg);
      if (S.flags.P) fl.push('#1a5fd4');
      if (S.flags.X) fl.push('#ffffff');
      return fl.length ? fl : ['#ff7a1a'];
    }
    const markSeq = seq.filter(it => it.type === 'mark').map(it => it.m).filter((m, i, a) => i === 0 || m !== a[i - 1]).slice(0, DSU || P.course === 'tri' ? 3 : 2);
    function drawWorld(ctx, sc) {
      const mpp = sc.mpp, tm = sc.t;
      if (fcom && !sc._tilt && KOS.Sprites && KOS.Sprites.drawCommittee) KOS.Sprites.drawCommittee(ctx, fcom.x, fcom.y, wd, { t: tm, windDir: wind.dir, flags: ['#0b5fd0'] });
      // committee boat with the signal flags (tilted: drawn by the scene prop, depth-sorted)
      if (!sc._tilt && KOS.Sprites && KOS.Sprites.drawCommittee) KOS.Sprites.drawCommittee(ctx, com.x, com.y, wd, { t: tm, windDir: wind.dir, flags: committeeFlags() });
      // favoured end sparkle (easy / normal, prestart)
      if (S.phase === 'pre' && assist !== 'pro' && Math.abs(P.bias || 0) >= 3 && S.sig.prep) {
        const e = P.bias > 0 ? pin : com, r = Math.max(4, 22 * mpp) * (1 + 0.15 * Math.sin(tm * 5));
        ctx.strokeStyle = 'rgba(62,224,143,0.85)'; ctx.lineWidth = Math.max(0.25, 3 * mpp); ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(e.x, e.y, r, 0, TAU); ctx.stroke();
        sc.pill(ctx, e.x, e.y, '★', { dy: -36, color: '#3ee08f' });
      }
      // live: the course route (start, marks, finish) as a faint dashed line on the big screen and before the gun, so the course shape is plain
      if (LIVE && (WATCH || S.phase === 'pre') && markSeq.length > 1) {
        ctx.setLineDash([10 * mpp, 8 * mpp]); ctx.lineWidth = Math.max(0.2, 2 * mpp); ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.beginPath();
        markSeq.forEach((m, i) => { if (i) ctx.lineTo(m.x, m.y); else ctx.moveTo(m.x, m.y); });
        if (P.course === 'tri') ctx.closePath();
        ctx.stroke(); ctx.setLineDash([]);
      }
      // last leg: chevrons across the finish line that point the way to cross it
      { const fi = !WATCH && me.rc.finT == null && S.phase !== 'pre' && seq[me.rc.leg];
        if (fi && fi.type === 'finish' && fi.dir !== 'any') {
          const dx = fi.dir === 'down' ? -FL.nrm.x : FL.nrm.x, dy = fi.dir === 'down' ? -FL.nrm.y : FL.nrm.y, k = Math.max(2.5, 14 * mpp), ph = (tm * 0.9) % 1;
          ctx.setLineDash([]); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(0.3, 3 * mpp);
          for (let i = 0; i < 4; i++) {
            const f = 0.2 + 0.2 * i, c = lpF(f), o = (ph - 0.5) * k * 1.6, cx = c.x + dx * o, cy = c.y + dy * o, px = -dy, py = dx;
            ctx.strokeStyle = 'rgba(255,255,255,' + (0.9 - Math.abs(ph - 0.5) * 1.2).toFixed(2) + ')';
            ctx.beginPath(); ctx.moveTo(cx - dx * k * 0.5 + px * k * 0.6, cy - dy * k * 0.5 + py * k * 0.6); ctx.lineTo(cx + dx * k * 0.5, cy + dy * k * 0.5); ctx.lineTo(cx - dx * k * 0.5 - px * k * 0.6, cy - dy * k * 0.5 - py * k * 0.6); ctx.stroke();
          }
        } }
      // next mark: pulsing target ring + 3-length zone
      const tg = currentTarget();
      if (tg && tg.mark) {
        ctx.setLineDash([6 * mpp, 5 * mpp]); ctx.lineWidth = Math.max(0.2, 2 * mpp);
        ctx.strokeStyle = 'rgba(255,255,255,0.55)';
        ctx.beginPath(); ctx.arc(tg.x, tg.y, zoneR, 0, TAU); ctx.stroke();
        const r = Math.max(5, 30 * mpp) * (1 + 0.15 * Math.sin(tm * 5));
        ctx.strokeStyle = 'rgba(255,181,71,0.9)'; ctx.lineWidth = Math.max(0.25, 3 * mpp);
        ctx.beginPath(); ctx.arc(tg.x, tg.y, r, 0, TAU); ctx.stroke();
        ctx.setLineDash([]);
      }
      // penalty turn ring round the player
      if (S.pen) {
        const fr = U.clamp(Math.abs(S.pen.acc) / S.pen.need, 0, 1), r = L * 1.4 + 6 * mpp;
        ctx.lineWidth = Math.max(0.25, 4 * mpp); ctx.strokeStyle = 'rgba(255,77,94,0.35)';
        ctx.beginPath(); ctx.arc(me.x, me.y, r, 0, TAU); ctx.stroke();
        ctx.strokeStyle = '#ff9a3d'; ctx.beginPath(); ctx.arc(me.x, me.y, r, -Math.PI / 2, -Math.PI / 2 + fr * TAU); ctx.stroke();
      }
    }
    function drawTargetArrow(ctx, sc) {
      if (S.introT < 3.2 || S.phase === 'finish') return;
      const tg = currentTarget(); if (!tg) return;
      const p = sc.worldToScreen(tg.x, tg.y), W = sc.w, H = sc.h;
      const hb = hud.el.getBoundingClientRect(), land = H < 500;
      const m = { l: land ? 150 : 34, r: land ? KOS.Input.sideR(ctrl) : 34, t: Math.max(60, hb.bottom + 34), b: land ? 60 : W < 700 ? 190 : 130 };
      const dist = Math.round(U.dist(tg, me));
      ctx.font = '900 13px ui-rounded,"Segoe UI",system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (p.x > m.l && p.x < W - m.r && p.y > m.t && p.y < H - m.b) {
        const by = p.y - 30 - Math.abs(Math.sin(sc.t * 4)) * 8;
        ctx.fillStyle = tg.color; ctx.strokeStyle = 'rgba(13,19,33,0.8)'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(p.x - 10, by - 8); ctx.lineTo(p.x + 10, by - 8); ctx.lineTo(p.x, by + 4); ctx.closePath(); ctx.stroke(); ctx.fill();
        return;
      }
      const cx = W / 2, cy = H / 2, dx = p.x - cx, dy = p.y - cy;
      const s = Math.min(Math.abs((dx > 0 ? W - m.r - cx : cx - m.l) / (dx || 1e-6)), Math.abs((dy > 0 ? H - m.b - cy : cy - m.t) / (dy || 1e-6)));
      const ax = cx + dx * s, ay = cy + dy * s, ang = Math.atan2(dy, dx);
      const pulse = 1 + 0.08 * Math.sin(sc.t * 6);
      ctx.save(); ctx.translate(ax, ay);
      ctx.fillStyle = 'rgba(13,19,33,0.72)'; ctx.beginPath(); ctx.arc(0, 0, 22 * pulse, 0, TAU); ctx.fill();
      ctx.strokeStyle = tg.color; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.rotate(ang); ctx.fillStyle = tg.color;
      ctx.beginPath(); ctx.moveTo(30 * pulse, 0); ctx.lineTo(19, -9); ctx.lineTo(19, 9); ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#fff'; ctx.fillText(tg.label, ax, ay);
      ctx.font = '800 10px ui-rounded,"Segoe UI",system-ui,sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillText(dist + ' m', ax, ay + 32);
    }

    function render(alpha) {
      for (const b of remotes) if (b.drawDx || b.drawDy) { b.x += b.drawDx; b.y += b.drawDy; } // remote boats are drawn with the visual easing
      try { scene.render(alpha); } finally { for (const b of remotes) if (b.drawDx || b.drawDy) { b.x -= b.drawDx; b.y -= b.drawDy; } }
    }
    // keep the screen awake for the whole live race (and re-take the lock when the page comes back to the foreground)
    let wakeLock = null, wakeVis = null;
    function takeWake() {
      try {
        if (destroyed || !navigator.wakeLock || document.hidden) return;
        navigator.wakeLock.request('screen').then(l => { if (destroyed) { l.release().catch(() => {}); return; } wakeLock = l; l.addEventListener('release', () => { if (wakeLock === l) wakeLock = null; }); }, () => {});
      } catch (e) { /* not supported */ }
    }
    if (LIVE) { takeWake(); wakeVis = () => { if (!document.hidden && !wakeLock) takeWake(); }; document.addEventListener('visibilitychange', wakeVis); }
    // the snapshot also goes out when the page is hidden or unloaded (a phone may be killed in the background without a pagehide)
    const snapOn = LIVE && !WATCH ? e => { if (e.type === 'pagehide' || document.hidden) saveSnap(); } : null;
    if (snapOn) { window.addEventListener('pagehide', snapOn); document.addEventListener('visibilitychange', snapOn); }
    function destroy() {
      destroyed = true;
      if (wakeVis) document.removeEventListener('visibilitychange', wakeVis);
      try { if (wakeLock) wakeLock.release().catch(() => {}); } catch (e) { /* ignore */ }
      liveOffs.forEach(f => f());
      if (banner) banner.remove();
      if (netEl) netEl.remove();
      if (snapOn) { window.removeEventListener('pagehide', snapOn); document.removeEventListener('visibilitychange', snapOn); }
      // leaving the race screen ("Til kortet", back, quit) only detaches: the seat stays and the title/hub banner leads back (spec E3).
      // An official result keeps the room open for a rematch; the lobby owns the session then
      // Our finish not confirmed yet (crossed the line offline, the unofficial result screen came up): the session stays and sends it
      // as soon as it is back, then lets go by itself (keepFin); otherwise the seat would end up lost/DNF although it finished
      if (LIVE && !(S.liveRes && !S.unofficial)) {
        saveSnap();
        const owed = !WATCH && me.rc.finT != null && !S.finAck && !S.gone && LIVE.keepFin && LIVE.keepFin(Math.round(me.rc.finT * 1000));
        if (!owed) LIVE.detach ? LIVE.detach() : LIVE.leave();
      }
      [wCount, wFollow, wEnd, fwinEl, hostBtn, hostMenu].forEach(e => { if (e) e.remove(); });
      for (const k in handlers) KOS.Events.off(k, handlers[k]);
      host.layer.removeEventListener('wheel', onWheel);
      host.layer.classList.remove('race-layer', 'race-go', 'race-pen', 'race-done');
      clearTimeout(cardTimer);
      host.layer.classList.remove('has-intro-card');
      if (introCard) { introCard.remove(); introCard = null; }
      if (coachIntro) coachIntro.close(true);
      ctrl.detach(); hud.destroy(); panel.remove(); card.remove(); if (board) board.remove(); if (dim) dim.remove();
      scene.destroy();
      try { KOS.Audio.ambient(null); KOS.Audio.engine(null); } catch (e) { /* optional */ }
    }
    function pause() { hideCoach(); try { KOS.Audio.ambient(null); } catch (e) { /* optional */ } }
    function resume() { ambient(); }
    function onResize() { scene.resize(); if (WATCH && S.follow) watchZoom(); else if (WATCH || S.introT < 3.2) fitCourse(); else applyZoom(); }

    // ---- test hooks: autopilot (KOS.AI sails the player's boat, start sequence included) and skipIntro
    let autopilot = null;
    
    function setAutopilot(on) { autopilot = on ? KOS.AI.createHelm(me, { skill: 0.97, aggression: 0.6, seed: 5 }) : null; }
    function autoPlan() { return me.rc.finT != null ? parkPlan : me.plan; }
    function skipIntro() { closeIntroCard(); S.introT = Math.max(S.introT, 3.21); if (WATCH) return; scene.fixedZoom = null; scene.follow(me); applyZoom(); if (S.phase === 'pre') { S.ff = !LIVE; } }
    const debug = {
      get seq() { return seq; }, get originFallback() { return originFallback; }, get order() { return order; }, get ap() { return autopilot; }, marks, pin, com, line, cb, fitCourse,
      jump(sec) { const n = Math.round(sec / KOS.DT); for (let i = 0; i < n && !S.done; i++) simStep(KOS.DT); },
      foul(rule) { penalize(me, rule === 'R31' ? 1 : 2, rule || 'R10', { reasonKey: 'rules.reason.R10', reasonVars: { give: t('rules.you'), stand: ai[0] && ai[0].short } }); },
      penAll() { boats.forEach(b => addPen(b, 1)); },
      finDirFrom, finOk, sOf, sOfF, get fl() { return FL; },
      walk(pts) { for (const q of pts) { const px = me.x, py = me.y; me.x = q.x; me.y = q.y; track(me, px, py); } return me.rc.leg; },
      crossFinish(x0, y0, x1, y1) { const px = me.x, py = me.y; me.x = x1; me.y = y1; track(me, x0, y0); me.x = px; me.y = py; return me.rc.finT != null; },
      setLeg(n) { setLeg(me, n); },
      finishNow() { if (me.rc.finT == null) finished(me); },
      complete,
      liveFeed(frame) { if (LIVE) onStates(frame); },
      lost: LOST, lostCfg: LOST_CFG,
      courseInfo() { return { kinds: seq.map((_, i) => legKind(i)), course: P.course, laps: P.laps, marks: marks.map(m => m.id), seq: seq.map(it => it.type === 'mark' ? it.m.id : it.type + (it.dir ? ':' + it.dir : '')) }; },
    };

    return { start, update, render, destroy, pause, resume, onResize, boat: me, boats, scene, state: S, ctrl, setAutopilot, skipIntro, debug, live: LIVE ? { remotes, goOffline, predict: b => (b.buf.stamped ? { x: b.x, y: b.y } : predictRemote(b, LIVE.serverNow())), netInfo: () => remotes.map(b => Object.assign({ rid: b.rid, name: b.short, lost: !!b.lost }, b.buf.info(LIVE.serverNow()))), get unofficial() { return !!S.unofficial; }, told: m => onFoulMsg(m) } : null, get controls() { return controls; } };
  }
})(typeof window !== 'undefined' ? window : globalThis);
