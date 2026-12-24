// KØS SEJL — js/ui/storage.js
// KOS.Storage: localStorage behind try/catch (key prefix 'kos.'), with an in-memory fallback
// when storage is blocked (private mode, file:// quirks). See SPEC.md.
(function (root) {
  const KOS = (root.KOS = root.KOS || {});
  const PREFIX = 'kos.';
  const mem = {};
  let ls = null;
  try {
    ls = root.localStorage;
    const probe = PREFIX + '__probe';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
  } catch (e) { ls = null; }

  function rawGet(k) {
    try { if (ls) return ls.getItem(PREFIX + k); } catch (e) { /* fall through */ }
    return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null;
  }
  function rawSet(k, s) {
    mem[k] = s;
    try { if (ls) ls.setItem(PREFIX + k, s); } catch (e) { /* quota / blocked: memory only */ }
  }
  function rawDel(k) {
    delete mem[k];
    try { if (ls) ls.removeItem(PREFIX + k); } catch (e) { /* ignore */ }
  }

  const DEFAULT_SETTINGS = {
    lang: 'da', sound: true, music: false, volume: 0.8, assist: 'easy', controls: 'auto', unlockAll: false, reducedMotion: false, lowFx: null, windUnit: 'ms', tilt: 'auto', view3d: false, view3dCam: 'cockpit', view3dOn: true, view3dQuality: 'auto',
  };

  function emit(name, payload) { if (KOS.Events && KOS.Events.emit) KOS.Events.emit(name, payload); }

  const knownBoat = id => !KOS.Boats || !Array.isArray(KOS.Boats.list) || KOS.Boats.list.some(b => b.id === id); // Boats.get() falls back to opti, so check the list
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

  let setCache = null; // {raw, god, s}: see Storage.settings
  const Storage = {
    available: !!ls,
    // validate(v) -> bool: a value that fails (hand-edited or half-written storage) falls back to def.
    get(k, def, validate) {
      const s = rawGet(k);
      if (s === null || s === undefined) return def;
      let v;
      try { v = JSON.parse(s); } catch (e) { return def; }
      if (typeof validate === 'function') { try { if (!validate(v)) return def; } catch (e) { return def; } }
      return v;
    },
    set(k, v) {
      if (v === undefined) { rawDel(k); return v; }
      try { rawSet(k, JSON.stringify(v)); } catch (e) { /* unserialisable */ }
      return v;
    },
    remove(k) { rawDel(k); },

    // God mode (testing): localStorage kos.godmode = "1", or open the game with #god=1 (#god=0 turns it off).
    // Unlocks everything and adds a "win" button to the pause menu.
    god() { try { return root.localStorage.getItem('kos.godmode') === '1'; } catch (e) { return false; } },
    setGod(on) { try { if (on) root.localStorage.setItem('kos.godmode', '1'); else root.localStorage.removeItem('kos.godmode'); } catch (e) { /* storage blocked */ } },
    // settings() is read several times per frame (reduced motion, input, layers): the parsed and checked result is kept, keyed on the raw
    // stored string and the God mode flag, so a write by any route (saveSettings, another tab, a test, the console) is seen at once.
    // Every call hands out its own copy (the two maps too): callers may change what they get without touching the kept one.
    settings() {
      const raw = rawGet('settings'), god = Storage.god();
      if (!setCache || setCache.raw !== raw || setCache.god !== god) setCache = { raw, god, s: Storage._settingsFrom(raw, god) };
      const s = Object.assign({}, setCache.s);
      s.view3dBy = Object.assign({}, s.view3dBy); s.view3dCamBy = Object.assign({}, s.view3dCamBy);
      return s;
    },
    _settingsFrom(raw, god) {
      let st = {};
      if (raw !== null && raw !== undefined) { try { const v = JSON.parse(raw); if (isObj(v)) st = v; } catch (e) { /* hand-edited: defaults */ } }
      const s = Object.assign({}, DEFAULT_SETTINGS, st);
      if (god) s.unlockAll = true;
      if (s.lang !== 'da' && s.lang !== 'en') s.lang = 'da';
      if (['easy', 'normal', 'pro'].indexOf(s.assist) < 0) s.assist = 'easy';
      if (['auto', 'tiller', 'buttons', 'joystick'].indexOf(s.controls) < 0) s.controls = 'auto';
      if (s.windUnit !== 'ms' && s.windUnit !== 'kn') s.windUnit = 'ms';
      if (['off', 'on', 'auto'].indexOf(s.tilt) < 0) s.tilt = 'auto';
      s.view3dOn = s.view3dOn !== false; // Settings: '3D view available' (default on), a parent can hide the 3D button entirely
      s.view3d = s.view3d === true; // 3D view: the remembered choice (the per-device quality 'view3dQ' is deliberately NOT here, it is not synced)
      if (['cockpit', 'chase', 'tv'].indexOf(s.view3dCam) < 0) s.view3dCam = 'cockpit';
      // 3D remembered choice per family (view3d modes spec 4.3): {family: boolean}; unknown family ids and non-booleans are dropped. Absent (never saved):
      // the legacy boolean seeds only sail and race, in memory (reading never writes). view3dCamBy: {family: 'cockpit'|'chase'|'tv'}, same rules.
      const FAM = ['sail', 'race', 'school', 'dock', 'rib', 'rowschool', 'nav', 'soslag', 'halloween', 'live'];
      const mapOf = (v, ok) => { const o = {}; if (isObj(v)) for (const k of FAM) if (Object.prototype.hasOwnProperty.call(v, k) && ok(v[k])) o[k] = v[k]; return o; };
      s.view3dBy = isObj(s.view3dBy) ? mapOf(s.view3dBy, x => typeof x === 'boolean') : { sail: s.view3d, race: s.view3d };
      s.view3dCamBy = mapOf(s.view3dCamBy, x => x === 'cockpit' || x === 'chase' || x === 'tv');
      if (['auto', 'high', 'med', 'low'].indexOf(s.view3dQuality) < 0) s.view3dQuality = 'auto'; // 3D quality: Auto probes the device, the others are used as-is
      s.volume = Math.max(0, Math.min(1, +s.volume || 0));
      return s;
    },
    saveSettings(s) {
      const next = Object.assign({}, Storage.settings(), s || {});
      // the seed of view3dBy (from the legacy boolean) lives only in memory: unless this call or an earlier one stored the map, it is not written,
      // so a later legacy boolean write (an older build, a test) still seeds sail and race
      const raw = Storage.get('settings', {}, isObj) || {}, out = Object.assign({}, next);
      if (!isObj(raw.view3dBy) && !(s && 'view3dBy' in s)) delete out.view3dBy;
      if (!isObj(raw.view3dCamBy) && !(s && 'view3dCamBy' in s)) delete out.view3dCamBy;
      Storage.set('settings', out);
      emit('settings', next);
      return next;
    },
    defaultSettings() { return Object.assign({}, DEFAULT_SETTINGS); },

    profile() { return Storage.get('profile', null, isObj); },
    // last boat chosen per pick activity (docs/specs/boat-pick.md): {pickKey: boatId}, invalid entries dropped
    boatPicks() {
      const raw = Storage.get('boatPick', {}, isObj) || {};
      return KOS.BoatPick ? KOS.BoatPick.cleanChoices(raw, knownBoat) : {};
    },
    setBoatPick(key, boatId) {
      const all = Storage.boatPicks();
      if (typeof key !== 'string' || !key || typeof boatId !== 'string' || !knownBoat(boatId)) return all;
      all[key] = boatId;
      Storage.set('boatPick', all);
      return all;
    },
    saveProfile(p) {
      const prev = Storage.profile() || {};
      const next = Object.assign({ createdAt: Date.now() }, prev, p || {});
      if (!next.createdAt) next.createdAt = Date.now();
      Storage.set('profile', next);
      emit('profile', next);
      return next;
    },

    _allProgress() { return Storage.get('progress', {}, isObj) || {}; },
    progress(id) {
      const p = Storage._allProgress()[id];
      return Object.assign({ stars: 0, best: 0, plays: 0, done: false }, p || {});
    },
    // result = {stars, score, timeMs, success, stats}
    record(id, result) {
      result = result || {};
      const all = Storage._allProgress();
      const prev = Object.assign({ stars: 0, best: 0, plays: 0, done: false }, all[id] || {});
      const stars = Math.max(0, Math.min(3, Math.round(+result.stars || 0)));
      const score = +result.score || 0;
      const starsGained = Math.max(0, stars - prev.stars);
      const newBest = prev.plays > 0 ? score > prev.best : score > 0;
      const firstDone = !prev.done && !!result.success;
      const next = {
        stars: Math.max(prev.stars, stars),
        best: Math.max(prev.best, score),
        plays: prev.plays + 1,
        done: prev.done || !!result.success,
        bestTimeMs: result.success && result.timeMs ? Math.min(prev.bestTimeMs || Infinity, result.timeMs) : prev.bestTimeMs,
        last: Date.now(),
      };
      all[id] = next;
      Storage.set('progress', all);
      // XP = stars × 100 for newly earned stars + bonuses (first finish, new best, a little for practice)
      const xpGained = starsGained * 100 + (firstDone ? 50 : 0) + (newBest && prev.plays > 0 ? 25 : 0) + (result.success ? 10 : 5);
      Storage.set('xp', Storage.xp() + xpGained);
      const out = { newBest: newBest && prev.plays > 0, starsGained, xpGained, firstDone, prev, progress: next };
      emit('progress', { id, result, out });
      return out;
    },
    totalStars() {
      const all = Storage._allProgress();
      let n = 0;
      for (const k in all) n += (all[k] && all[k].stars) || 0;
      return n;
    },
    xp() { return +Storage.get('xp', 0) || 0; },
    addXp(n) { Storage.set('xp', Storage.xp() + (+n || 0)); return Storage.xp(); },

    badges() { return Storage.get('badges', [], Array.isArray) || []; },
    hasBadge(id) { return Storage.badges().indexOf(id) >= 0; },
    award(badgeId) {
      const b = Storage.badges();
      if (b.indexOf(badgeId) >= 0) return false;
      b.push(badgeId);
      Storage.set('badges', b);
      emit('badge', badgeId);
      return true;
    },

    // wipe progress (keeps settings unless all = true)
    reset(all) {
      ['progress', 'xp', 'badges', 'profile', 'boat', 'boatPick'].forEach(rawDel);
      if (all) rawDel('settings');
      emit('progress', { reset: true });
    },
  };

  KOS.Storage = Storage;

  if (KOS.Activities && KOS.Activities.setProgressSource) {
    KOS.Activities.setProgressSource({
      stars: id => Storage.progress(id).stars,
      done: id => Storage.progress(id).done,
      total: () => Storage.totalStars(),
      unlockAll: () => !!Storage.settings().unlockAll,
    });
  }
})(typeof window !== 'undefined' ? window : globalThis);
