/* hiu.sh poem generator.
   The poem code below is copied unchanged from the phrase-to-seed project (js/page.js, app
   v1.0.152, the part from "Random visual sentence" up to toSegments), so a poem made here is made
   exactly as the phrase-to-seed app makes it. Only this wrapper is new. It uses:
     - window.PHRASE_WORDS  the word lists, from the dictionaries folder (also copied unchanged)
     - the BIP-39 English word list, passed in, to keep BIP-39 words out of the poem */
window.HIUSH_POEM = function (wordlist) {
    'use strict';
    const WORD_SET = new Set(wordlist);
    const {
      OPINION, SIZE, AGE, SHAPE, ORIGIN, PURPOSE, COLORS, MATERIALS, PERSON_OPINION, ANIMAL_OPINION,
      PLACE_OPINION, DAYTIME_OPINION, PERSON_SIZE, ANIMAL_SIZE, PLACE_SIZE, LIVING_AGE, PLACE_AGE,
      ANIMAL_COLORS, NATURE_OPINION, OBJECT_OPINION, OBJECT_SIZE, OBJECT_AGE, PEOPLE, ANIMALS,
      OBJECTS, CLOTHES, QUANTITIES_BASE, ANIMAL_POSES, OBJECT_POSES, NATURAL_PLACES, SURFACE_PLACES,
      AREA_PLACES, MASS_PLACES, LIGHT_NOUNS, DAYTIMES, TIME_PHRASES, PLACEMENT_FIXED, PREPS_PLACE,
      PREPS_BACKGROUND, SHE_NAMES, HE_NAMES, RESULT_JOINERS, OBJECT_VERBS, ANIMAL_VERBS,
      STORY_PREPS, REASONS, RELATIVES, REACTIONS, PLANS, EVENTS, PETS, PET_SHARED_ACTIONS,
      PET_ACTIONS, PET_KIND, SCENE_LINKS, OUTRO_JOINERS, OUTRO_THINGS, OUTRO_MANNERS, OUTRO_WHERE,
      MEANING_CLOSERS, MANNER_CLOSERS, CLOSING_VERBS, CLOSING_THINGS, IRREGULAR_PLURALS, SINGULAR_S,
      CONCLUSION_STARTS, RHYME_FAMILIES, POEM_VERBS, POEM_FEELINGS, POEM_COLORS, POEM_STARTS, POEM_JOINERS,
      NAME_RHYMES, POEM_INTROS,
    } = window.PHRASE_WORDS;
    // Unbiased random integer in [0, n). Rejects values that would skew the result.
    function randInt(n) {
      const limit = Math.floor(4294967296 / n) * n;
      const buf = new Uint32Array(1);
      do {
        crypto.getRandomValues(buf);
      } while (buf[0] >= limit);
      return buf[0] % n;
    }
    // Random visual sentence for the phrase generator. It is one long line of plain English with
    // no punctuation, built as a small story that can be pictured: someone with a name does something
    // somewhere, someone close to them reacts, and something follows. Optional parts (a time, a pet, a
    // reason, a second reaction, a second result, a closing phrase) are added while the bits are below
    // the seed's strength; a long seed goes on with the same characters in a second scene. Every noun
    // takes one to three adjectives that suit it, in English order:
    //   opinion, size, age, shape, colour, origin, material, purpose, then the noun
    // Every choice is made at random from a list, and its bits (log2 of the options) are added to a
    // running total, so a sentence stops as soon as it has enough entropy. A noun or name is used only
    // once in a sentence.

    // The adjective groups in order, so a noun phrase can take words from them in turn.
    const GROUPS = [OPINION, SIZE, AGE, SHAPE, COLORS, ORIGIN, MATERIALS, PURPOSE];
    const PERSON_GROUPS = [PERSON_OPINION, PERSON_SIZE, LIVING_AGE];  // "a cheerful tall young chef"
    const ANIMAL_GROUPS = [ANIMAL_OPINION, ANIMAL_SIZE, ANIMAL_COLORS];  // "a friendly big brown horse", never "an old puppy"
    const NATURE_GROUPS = [NATURE_OPINION, PLACE_SIZE];
    const PLACE_GROUPS = [PLACE_OPINION, PLACE_SIZE, PLACE_AGE];  // "a lovely wide old meadow", never "a purple riverbank"
    const DAYTIME_GROUPS = [DAYTIME_OPINION];  // "on a peaceful winter morning"
    const ALL_GROUPS = GROUPS;
    const OBJECT_GROUPS = [OBJECT_OPINION, OBJECT_SIZE, OBJECT_AGE, COLORS];  // "a pretty little old blue boat"

    const QUANTITIES = {
      people: [...QUANTITIES_BASE, 'a group of', 'a crowd of'],
      animals: [...QUANTITIES_BASE, 'a group of', 'a family of'],
      objects: [...QUANTITIES_BASE, 'a row of'],
    };
    function isPlural(noun) { return /s$/.test(noun) && !SINGULAR_S.includes(noun); }

    // "a" or "an", chosen by the sound of the next word.
    // Words that start with a "you" sound take "a": "a uniform".
    function indef(word) {
      if (/^(uni|use|eu)/i.test(word)) return 'a ';
      return /^[aeiou]/i.test(word) ? 'an ' : 'a ';
    }

    // The plural of a noun: only the last word changes, such as "old men" or "butterflies".
    function pluralize(phrase) {
      const words = phrase.split(' ');
      const last = words.pop();
      let plural;
      if (IRREGULAR_PLURALS[last]) plural = IRREGULAR_PLURALS[last];
      else if (/(s|x|ch|sh)$/.test(last)) plural = last + 'es';
      else if (/[^aeiou]y$/.test(last)) plural = last.slice(0, -1) + 'ies';
      else plural = last + 's';
      return [...words, plural].join(' ');
    }

    // Pick one entry at random, and add its bits to the running total.
    function choose(list, state) {
      state.bits += Math.log2(list.length);
      return list[randInt(list.length)];
    }

    // Pick one entry with the given weights. The bits are -log2 of its probability, so they stay exact.
    function pickWeighted(list, weights, state) {
      const total = weights.reduce((x, y) => x + y, 0);
      // v1.0.109 (app): secure random numbers here too, like every other pick
      let r = Number.isInteger(total) ? randInt(total) : randInt(4294967296) / 4294967296 * total;
      for (let i = 0; i < list.length; i++) {
        if (r < weights[i]) { state.bits += Math.log2(total / weights[i]); return list[i]; }
        r -= weights[i];
      }
      const last = list.length - 1;
      state.bits += Math.log2(total / weights[last]);
      return list[last];
    }

    // Pick one entry, leaving out any in the exclude list. The bits are those of the entries left.
    function pickFrom(list, state, exclude) {
      const allowed = exclude ? list.filter(x => !exclude.includes(x)) : list;
      return choose(allowed.length ? allowed : list, state);
    }

    // BIP39 words. A sentence has a budget of BIP39 words: none with "Do not include", and with "Allow
    // BIP39 words" one for every 12 seed words (one for 12 to 21 words, two for 24). Each pick from a table
    // is made only among the entries whose BIP39 words fit in what is left of the budget, and then takes
    // them out of it. Which entries are left depends only on the picks made before, so every pick is still
    // fair among the entries it was made from and the bits stay exact. Every table has entries with no
    // BIP39 word, so a pick never runs out of entries. The joining words between parts hold none.
    function entryText(e) {
      if (typeof e === 'string') return e;
      if (Array.isArray(e) && typeof e[0] === 'string') return e[0];
      return '';
    }
    function bipCount(text) {
      return text.toLowerCase().split(/[^a-z]+/).filter(w => WORD_SET.has(w)).length;
    }
    function fit(list, state) {
      return list.filter(e => bipCount(entryText(e)) <= state.bipLeft);
    }
    function spend(e, state) {
      state.bipLeft -= bipCount(entryText(e));
      return e;
    }
    // Each pick from a table is kept as a slot: its words, its table, its bits and its kind, so the word
    // can be changed later by clicking it.
    function record(e, table, count, state, tag) {
      const text = entryText(e);
      if (text) state.slots.push({ text, table, bits: Math.log2(count), tag: tag || '' });
      return e;
    }
    // Pick one entry of a table at random among those that fit the budget.
    function pick(list, state, tag) {
      const options = fit(list, state);
      return record(spend(choose(options, state), state), list, options.length, state, tag);
    }

    // Pick a noun that has not been used in this sentence, and mark it as used.
    function pickNoun(list, state, tag) {
      const options = fit(list, state);
      const free = options.filter(x => !state.used.has(x));
      const from = free.length ? free : options;
      const noun = record(spend(choose(from, state), state), list, from.length, state, tag);
      state.used.add(noun);
      return noun;
    }

    // The kind of a noun, so it takes only the adjective groups that suit it.
    function groupsFor(noun) {
      const base = noun.split(' ').pop();
      const is = list => list.some(w => w === noun || pluralize(w) === noun || w === base || pluralize(w) === base);
      if (is(PEOPLE)) return PERSON_GROUPS;
      if (is(ANIMALS)) return ANIMAL_GROUPS;
      if (NATURAL_PLACES.includes(noun)) return NATURE_GROUPS;
      if (SURFACE_PLACES.includes(noun) || AREA_PLACES.includes(noun)) return PLACE_GROUPS;
      if (DAYTIMES.includes(noun)) return DAYTIME_GROUPS;
      if (is(OBJECTS)) return OBJECT_GROUPS;
      return ALL_GROUPS;
    }

    // A noun described in full: one to three adjectives (30, 40 and 30 percent), taken from the groups
    // that suit the noun, in English order, with at most one from each group. A noun with fewer groups
    // takes at most that many adjectives, with the same weights cut short. Returns the words, without an article.
    function nounPhrase(state, noun) {
      const allowed = groupsFor(noun);
      const most = Math.min(3, allowed.length);
      const count = pickWeighted([1, 2, 3].slice(0, most), [30, 40, 30].slice(0, most), state);
      const remaining = allowed.map((_, i) => i);
      const picked = [];
      for (let j = 0; j < count; j++) {
        const index = choose(remaining, state);
        remaining.splice(remaining.indexOf(index), 1);
        picked.push(index);
      }
      picked.sort((x, y) => x - y);
      const used = state.words || (state.words = new Set());
      const words = picked.map(i => {
        const options = fit(allowed[i], state);
        const free = options.filter(x => !used.has(x));
        const from = free.length ? free : options;
        const w = record(spend(choose(from, state), state), allowed[i], from.length, state, 'adj');
        used.add(w);
        return w;
      });
      return [...words, noun].join(' ');
    }

    // A place described in full, with the article that suits it: a singular place is new, so "a"; a
    // plural place takes none; a mass place takes "the".
    function placePhrase(state, noun) {
      const phrase = nounPhrase(state, noun);
      if (MASS_PLACES.includes(noun)) return 'the ' + phrase;
      if (isPlural(noun)) return phrase;
      return indef(phrase) + phrase;
    }

    // A noun phrase with its article: "a lovely old ... table".
    function indefPhrase(state, noun) {
      const phrase = nounPhrase(state, noun);
      return indef(phrase) + phrase;
    }

    // A person, animal or thing used as the object of a pose or an extra detail.
    function objectPhrase(state) { return indefPhrase(state, pickNoun(OBJECTS, state)); }
    function personPhrase(state) { return indefPhrase(state, pickNoun(PEOPLE, state)); }
    function animalPhrase(state) { return indefPhrase(state, pickNoun(ANIMALS, state)); }

    // The poses: each one is a function that returns the words for what the subject is doing.
    const POSES = [
      st => 'standing',
      st => 'sitting',
      st => 'kneeling',
      st => 'smiling',
      st => 'laughing',
      st => 'running',
      st => 'walking',
      st => 'waving',
      st => 'dancing',
      st => 'looking up',
      st => 'reaching up',
      st => 'leaning',
      st => 'playing',
      st => 'holding ' + objectPhrase(st),
      st => 'carrying ' + objectPhrase(st),
      st => 'painting ' + objectPhrase(st),
      st => 'lifting ' + personPhrase(st) + ' high',
      st => 'picking up ' + personPhrase(st),
      st => 'hugging ' + personPhrase(st),
      st => 'pointing at ' + animalPhrase(st),
      st => 'feeding ' + animalPhrase(st),
    ];

    // A group of subjects, or one subject, described in full. Returns the words, whether the
    // group is plural, so that the verb can say "is" or "are", and its kind, so the pose can suit it.
    function subjectGroup(state) {
      const kind = choose(['people', 'animals', 'objects'], state);
      const list = kind === 'people' ? PEOPLE : kind === 'animals' ? ANIMALS : OBJECTS;
      if (choose([false, true], state)) {
        const noun = pickNoun(list, state);
        const quantity = choose(QUANTITIES[kind], state);
        return { text: quantity + ' ' + nounPhrase(state, pluralize(noun)), plural: true, kind };
      }
      return { text: indefPhrase(state, pickNoun(list, state)), plural: false, kind };
    }

    // The first unit: the subject, sometimes what it wears, and what it is doing. Only people wear
    // clothes, and the clothes come straight after them: "a chef wearing a red apron is waving".
    function subjectUnit(state) {
      const group = subjectGroup(state);
      let wearing = '';
      if (group.kind === 'people' && choose([false, true], state)) {
        const garment = pickNoun(CLOTHES, state);
        wearing = ' wearing ' + (isPlural(garment) ? nounPhrase(state, garment) : indefPhrase(state, garment));
      }
      const pose = group.kind === 'people' ? choose(POSES, state)(state)
        : choose(group.kind === 'animals' ? ANIMAL_POSES : OBJECT_POSES, state);
      return group.text + wearing + (group.plural ? ' are ' : ' is ') + pose;
    }

    // The background: a preposition, then a place described in full, such as "in front of the ...".
    function backgroundUnit(state) {
      const place = () => placePhrase(state, pickNoun([...SURFACE_PLACES, ...AREA_PLACES], state));
      let text = choose(PREPS_BACKGROUND, state) + ' ' + place();
      if (choose([false, true], state)) text += ' and ' + place();
      return text;
    }

    // A placement: a fixed phrase, or a preposition and a place, such as "behind the mountains".
    function placement(state) {
      if (choose([false, true], state)) return choose(PLACEMENT_FIXED, state);
      return choose(PREPS_PLACE, state) + ' ' + placePhrase(state, pickNoun([...SURFACE_PLACES, ...AREA_PLACES], state));
    }

    // The light: a sky, a light, a day, or a time phrase.
    function lightUnit(state) {
      const kind = choose(['light', 'day', 'time'], state);
      if (kind === 'light') return 'in the ' + pick(LIGHT_NOUNS, state);
      if (kind === 'day') return 'on ' + indefPhrase(state, pick(DAYTIMES, state));
      return pick(TIME_PHRASES, state);
    }

    function outroFrame(state) {
      const [thing, verbs] = pick(OUTRO_THINGS, state, 'thing');
      return [pick(OUTRO_JOINERS, state), thing, pick(verbs, state, 'verb'), pick(OUTRO_MANNERS, state),
        pick(OUTRO_WHERE, state)].filter(Boolean).join(' ');
    }

    function closerUnit(state) {
      const kind = pickWeighted(['frame', 'meaning'], [65, 35], state);
      if (kind === 'frame') return outroFrame(state);
      if (kind === 'meaning') return pick(MEANING_CLOSERS, state);
      if (kind === 'place') return 'in the ' + pickNoun(AREA_PLACES, state, 'place');
      if (kind === 'time') return pick(TIME_PHRASES, state);
      if (kind === 'sun') return 'as the sun ' + pick(CLOSING_VERBS, state);
      if (kind === 'manner') return pick(MANNER_CLOSERS, state);
      const [thing, verb] = pick(CLOSING_THINGS, state);
      return 'while ' + thing + ' ' + verb + ' slowly';
    }

    // Extra units, each one joined by its own word. A surface takes "on the", an area takes "in the".
    function extraUnit(state, type) {
      if (type === 'while') return 'while ' + subjectUnit(state);
      if (type === 'with') return 'with ' + objectPhrase(state) + ' ' + placement(state);
      if (choose([false, true], state)) {
        return 'and there is ' + objectPhrase(state) + ' on ' + placePhrase(state, pickNoun(SURFACE_PLACES, state));
      }
      return 'and there is ' + objectPhrase(state) + ' in ' + placePhrase(state, pickNoun(AREA_PLACES, state));
    }

    const ALL_NAMES = [...SHE_NAMES, ...HE_NAMES];

    // The main character or characters, with the words that point back to them.
    function storyCharacters(state) {
      if (pickWeighted(['one', 'two'], [3, 1], state) === 'two') {
        const text = pickNoun(ALL_NAMES, state) + ' and ' + pickNoun(ALL_NAMES, state);
        return { text, be: 'are', subj: 'both of them', poss: 'their', decide: 'plan' };
      }
      const she = choose([true, false], state);
      const name = pickNoun(she ? SHE_NAMES : HE_NAMES, state);
      return { text: name, be: 'is', subj: she ? 'she' : 'he', poss: she ? 'her' : 'his', decide: 'decides' };
    }

    // What they are doing: a verb and a thing or an animal, described with one to three adjectives.
    function storyAction(state) {
      if (pickWeighted(['object', 'animal'], [2, 1], state) === 'animal') {
        return pickNoun(ANIMAL_VERBS, state) + ' ' + animalPhrase(state);
      }
      return pickNoun(OBJECT_VERBS, state) + ' ' + objectPhrase(state);
    }

    // Someone close to them, without a name, so a sentence holds only the main characters' names:
    // "her best friend".
    function storyRelative(state, who) {
      const [word] = pickNoun(RELATIVES, state);
      return who.poss + ' ' + word;
    }

    // One scene: its fixed parts, and the optional parts that can be added while bits are short.
    // A later scene keeps the same characters and names them by pronoun: "and after lunch she is ...".
    function storyScene(state, first, before) {
      const who = before ? { ...before, text: before.subj } : storyCharacters(state);
      const scene = {
        who, link: '', light: '', reason: '', pet: '', reaction2: '', result2: '',
        main: who.text + ' ' + who.be + ' ' + storyAction(state) + ' ' + pick(STORY_PREPS, state) + ' ' +
          placePhrase(state, pickNoun([...SURFACE_PLACES, ...AREA_PLACES], state, 'place')),
        reaction: 'while ' + storyRelative(state, who) + ' ' + pickNoun(REACTIONS, state),
        optional: first ? ['light', 'reason', 'pet', 'reaction2'] : ['reason', 'reaction2'],
      };
      // A later scene is a sentence of its own, so its link drops the "and": "later that day".
      if (!first) scene.link = pickNoun(SCENE_LINKS, state).replace(/^and /, '');
      return scene;
    }

    // Add one optional part to a scene.
    function addOptional(state, scene, part) {
      const who = scene.who;
      if (part === 'light') scene.light = lightUnit(state);
      if (part === 'reason') scene.reason = pickNoun(REASONS, state);
      if (part === 'pet') {
        const pet = pick(PETS, state, 'pet');
        const actions = [...PET_SHARED_ACTIONS, ...PET_ACTIONS[PET_KIND[pet]]];
        scene.pet = 'with ' + who.poss + ' ' + pet + ' ' + pick(actions, state, 'petAction');
      }
      if (part === 'reaction2') scene.reaction2 = 'and ' + storyRelative(state, who) + ' ' + pickNoun(REACTIONS, state);
      if (part === 'result2') scene.result2 = pickNoun(RESULT_JOINERS, state) + ' ' + pickNoun(EVENTS, state);
      if (part === 'closer') scene.closer = closerUnit(state);
    }

    // The words of a scene, in story order.
    function sceneText(s) {
      return [s.link, s.light, s.main, s.pet, s.reason, s.reaction, s.reaction2].filter(Boolean).join(' ');
    }

    // The second sentence: a short conclusion that starts on its own, such as "in the end she decides to
    // start a band" or "by sunset the whole street joins in". It can take a second result and a closing
    // phrase while bits are short.
    function storyConclusion(state, who) {
      const start = pickNoun(CONCLUSION_STARTS, state);
      const body = choose(['plan', 'event'], state) === 'plan'
        ? who.subj + ' ' + who.decide + ' to ' + pickNoun(PLANS, state)
        : pickNoun(EVENTS, state);
      return { text: start + ' ' + body, result2: '', closer: '', optional: ['result2', 'closer'] };
    }

    // Two sentences are kept apart by a double space and no full stop. The normaliser turns any run of
    // spaces into one, so the phrase gives the same seed typed with one space or two.
    const SENTENCE_GAP = '  ';

    // Build one candidate sentence: a first scene, then optional parts in random order while the bits
    // are below the target, then a second scene with the same characters if still short. A closing phrase is one of the optional
    // parts, so a short sentence can end on its story. Returns the text and the bits of that candidate.
    // Two sentences: the first scene and its conclusion, then optional parts of either, in random order,
    // while the bits are below the target. A 12-word seed always fits in these two. A long seed that is
    // still short gets a further scene with the same characters as a sentence of its own, before the
    // conclusion ("later that day she is ..."), so no sentence grows too long to follow.
    function buildRunOn(targetBits, bipCap) {
      const state = { bits: 0, used: new Set(), words: new Set(), bipLeft: bipCap, slots: [] };
      const scenes = [storyScene(state, true)];
      const end = storyConclusion(state, scenes[0].who);
      while (state.bits < targetBits) {
        const scene = scenes[scenes.length - 1];
        const parts = [...scene.optional.map(p => ['scene', p]), ...end.optional.map(p => ['end', p])];
        if (parts.length) {
          const [where, part] = choose(parts, state);
          const target = where === 'scene' ? scene : end;
          target.optional = target.optional.filter(p => p !== part);
          addOptional(state, target, part);
        } else {
          scenes.push(storyScene(state, false, scenes[0].who));
        }
      }
      const second = [end.text, end.result2, end.closer].filter(Boolean).join(' ');
      const text = [...scenes.map(sceneText), second].join(SENTENCE_GAP);
      return { text, bits: state.bits, slots: state.slots };
    }

    // ---- Rhyming poem ----
    // Pairs of lines whose last words rhyme, each line kept apart by a double space, like the sentences:
    //   meet ted  who dreams of a cozy bed  at noon he spots a little bug  while his cousin finds a mug
    // Half the poems open on the main character's name, with the next line rhyming on it ("meet ted  who
    // dreams of a cozy bed"); the others open "emma paints a happy snail". A later first line starts with
    // a time or place and "she" or "he"; a second line brings in someone close to them. Each pair picks a
    // rhyme family, then a word from it for each line, never the same word twice, so the rhyme costs bits
    // and a poem needs a few more lines than a sentence. The normaliser turns any run of spaces or line
    // breaks into one space, so the poem gives the same seed however its gaps are typed.
    function poemAdjectives(state) {
      // v1.0.81 (app): one, two, three or four adjectives, with chances 20%, 30%, 30%, 20% (Ofir).
      // One is a feeling or a colour; more is that many minus one feelings, then a colour.
      const n = pickWeighted([1, 2, 3, 4], [20, 30, 30, 20], state);
      const words = [];
      if (n === 1) {
        words.push(choose(['feeling', 'colour'], state) === 'feeling' ? pickNoun(POEM_FEELINGS, state, 'adj') : pickNoun(POEM_COLORS, state, 'adj'));
      } else {
        for (let k = 0; k < n - 1; k++) words.push(pickNoun(POEM_FEELINGS, state, 'adj'));
        words.push(pickNoun(POEM_COLORS, state, 'adj'));
      }
      return words;
    }
    function poemThing(state, family, usedRhymes) {
      const words = poemAdjectives(state);
      const free = family.filter(w => !usedRhymes.has(w));
      const rhyme = record(choose(free, state), family, free.length, state, 'rhyme');
      usedRhymes.add(rhyme);
      const phrase = [...words, rhyme].join(' ');
      return indef(phrase) + phrase;
    }

    // v1.0.108 (app): pick a rhyme family with a weight of n x (n-1), the number of ordered pairs of
    // different words it holds, so every pair of rhyming words is equally likely. Uses the same secure
    // random numbers as choose(), and the bits stay exact (-log2 of the family's probability).
    function pickFamily(families, state) {
      const weights = families.map(f => f.length * (f.length - 1));
      const total = weights.reduce((x, y) => x + y, 0);
      let r = randInt(total);
      for (let i = 0; i < families.length; i++) {
        if (r < weights[i]) { state.bits += Math.log2(total / weights[i]); return families[i]; }
        r -= weights[i];
      }
    }

    function buildPoem(targetBits, bipCap) {
      const state = { bits: 0, used: new Set(), words: new Set(), bipLeft: bipCap, slots: [] };
      const usedFamilies = new Set();
      const lines = [];
      let name, she, it = false;
      // v1.0.131 (app): the poem still follows one subject, but it is a person or an animal at random,
      // and only a person can get the "meet ted" opening, so far fewer poems start with a name.
      const animalsFit = fit(ANIMALS, state).length > 0;
      const subject = animalsFit ? choose(['person', 'animal'], state) : 'person';
      if (subject === 'animal') {
        it = true;
        name = 'the ' + pickNoun(ANIMALS, state);
      } else if (choose(['name', 'plain'], state) === 'name') {
        // The opening pair rhymes on the name: "meet ted  who dreams of a cozy bed".
        const [n, sex, rhymes] = choose(NAME_RHYMES, state);
        name = n; she = sex === 'f';
        state.used.add(n);
        const usedRhymes = new Set();
        lines.push(pickNoun(POEM_INTROS, state) + ' ' + name);
        const form = choose(['who', 'with', 'and'], state);
        if (form === 'who') lines.push('who ' + pickNoun(POEM_VERBS, state, 'verb') + ' ' + poemThing(state, rhymes, usedRhymes));
        else if (form === 'with') lines.push('with ' + poemThing(state, rhymes, usedRhymes));
        else {
          const words = poemAdjectives(state);
          const rhyme = record(choose(rhymes, state), rhymes, rhymes.length, state, 'rhyme');
          lines.push('and ' + (she ? 'her' : 'his') + ' ' + [...words, rhyme].join(' '));
        }
        // The things it rhymed on are not used again in a later pair.
        RHYME_FAMILIES.filter(f => f.some(w => rhymes.includes(w))).forEach(f => usedFamilies.add(f));
      } else {
        she = choose([true, false], state);
        name = pickNoun(she ? SHE_NAMES : HE_NAMES, state);
      }
      const who = it ? { subj: 'it', poss: 'its' } : { subj: she ? 'she' : 'he', poss: she ? 'her' : 'his' };
      while (state.bits < targetBits) {
        const free = RHYME_FAMILIES.filter(f => !usedFamilies.has(f));
        const family = pickFamily(free.length ? free : RHYME_FAMILIES, state);
        usedFamilies.add(family);
        const usedRhymes = new Set();
        // v1.0.73 (app): each pair picks a shape at random, so lines are not always short then long:
        // 'second' puts the relative in the second line (as before), 'first' puts them in the first line,
        // 'neither' keeps both lines short. The shape is a counted random choice, so it adds bits.
        // v1.0.75 (app): in the first line the relative goes before the subject, so the rhyme still ends
        // the line: "at sunrise with her cousin she spots a little bug  while she finds a mug".
        const shape = choose(['second', 'first', 'neither'], state);
        // v1.0.131 (app): the first line may open with a time phrase too ("at dawn the fox spots ...")
        const start = (lines.length || choose(['start', 'bare'], state) === 'start') ? pickNoun(POEM_STARTS, state) + ' ' : '';
        const withRel = shape === 'first' ? 'with ' + storyRelative(state, who) + ' ' : '';
        const opener = start + withRel + (lines.length ? who.subj : name);
        lines.push(opener + ' ' + pickNoun(POEM_VERBS, state, 'verb') + ' ' + poemThing(state, family, usedRhymes));
        lines.push(pickNoun(POEM_JOINERS, state) + ' ' + (shape === 'second' ? storyRelative(state, who) : who.subj) + ' ' +
          pickNoun(POEM_VERBS, state, 'verb') + ' ' + poemThing(state, family, usedRhymes));
      }
      return { text: lines.join(SENTENCE_GAP), bits: state.bits, slots: state.slots };
    }

    // Make one visual sentence whose bits are close to the target, and never below it. Candidates are
    // built at random, and the one with the fewest bits above the target is kept. Stops early when a
    // candidate lands within 3% of the target.
    // bipCap is the most BIP39 words the sentence may hold: 0 for "Do not include".
    // A capital at the start of the text and after every double space or line break.
    function capitalise(text) {
      return text.replace(/(^|  |\n)([a-z])/g, (m, gap, c) => gap + c.toUpperCase());
    }

    function makeRunOn(targetBits, caseSensitive, bipCap = 1, rhyme = false) {
      let best = null;
      for (let attempt = 0; attempt < 300; attempt++) {
        const candidate = rhyme ? buildPoem(targetBits, bipCap) : buildRunOn(targetBits, bipCap);
        if (best === null || candidate.bits < best.bits) best = candidate;
        if (best.bits <= targetBits * 1.03) break;
      }
      let text = best.text;
      // Names and days keep their capital, and each sentence and each line of a poem starts with one.
      // With case sensitive off (the default) the phrase is lowercased before it becomes a seed, so the
      // capitals are only there to read and never change the seed.
      text = capitalise(text);
      return { text, bits: best.bits, segments: toSegments(text, best.slots), cap: bipCap, caseSensitive };
    }

    // ---- Changing one word of a generated sentence ----
    // The sentence is split into segments: plain joining words, and slots that came from a table. Each
    // slot is found in the text, longest first, as whole words not already claimed by another slot.
    function toSegments(text, slots) {
      const low = text.toLowerCase();
      const taken = [];
      const placed = [];
      const free = (a, b) => taken.every(([x, y]) => b <= x || a >= y);
      for (const slot of [...slots].sort((x, y) => y.text.length - x.text.length)) {
        const word = slot.text.toLowerCase();
        for (let at = low.indexOf(word); at >= 0; at = low.indexOf(word, at + 1)) {
          const end = at + word.length;
          const whole = (at === 0 || /\s/.test(low[at - 1])) && (end === low.length || /\s/.test(low[end]));
          if (whole && free(at, end)) { taken.push([at, end]); placed.push({ at, end, slot }); break; }
        }
      }
      placed.sort((x, y) => x.at - y.at);
      const segments = [];
      let pos = 0;
      for (const p of placed) {
        if (p.at > pos) segments.push({ text: text.slice(pos, p.at) });
        segments.push({ text: text.slice(p.at, p.end), slot: { ...p.slot, hand: false } });
        pos = p.end;
      }
      if (pos < text.length) segments.push({ text: text.slice(pos) });
      return segments;
    }

    // A 12-word seed needs 128 bits. Same settings as the phrase-to-seed app's defaults:
    // rhyming poem on, no BIP-39 words in the poem.
    return function makePoem() { return makeRunOn(128, false, 0, true).text; };
};
