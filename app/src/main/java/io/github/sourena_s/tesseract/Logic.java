package io.github.sourena_s.tesseract;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * The reading logic, as js/logic.js (keep the two in step; web-tests/fixtures/logic-cases.txt tests both).
 *
 * A logic is a list of groups; a paper comes through when any one group matches its title or abstract (OR). A group is
 * parts separated by commas, all of which must appear (AND). A part is a keyword, or "@name" for a Concept: a named set
 * of keywords, any one of which will do. Keywords match whole words at their start, British and American spellings
 * alike, with or without hyphens and accents. Plain Java (no Android classes), so it is tested on the computer too.
 */
final class Logic {

    private Logic() { }

    /** British ae / oe, only in the stems that have them (not "does", "ape" or "aerobic"). */
    private static final String[][] AE_OE = { { "aem", "em" }, { "aesth", "esth" }, { "paed", "ped" }, { "aetiol", "etiol" }, { "gynaec", "gynec" },
            { "faec", "fec" }, { "caes", "ces" }, { "palaeo", "paleo" }, { "archaeo", "archeo" }, { "oedem", "edem" }, { "oestr", "estr" },
            { "oesoph", "esoph" }, { "foet", "fet" }, { "coeli", "celi" }, { "rrhoe", "rrhe" }, { "amoeb", "ameb" }, { "pnoe", "pne" },
            { "manoeuv", "maneuv" }, { "homoeo", "homeo" } };

    /** One word in its American spelling, plurals in -ies and -ses as their singular (the same rules in logic.js). */
    static String canonWord(String w) {
        w = w.replaceFirst("^ageing", "aging").replaceFirst("^grey", "gray").replaceFirst("^programme", "program")
                .replaceFirst("^aluminium", "aluminum").replaceFirst("^mould", "mold").replaceFirst("^sulph", "sulf");
        for (String[] p : AE_OE) if (w.contains(p[0])) w = w.replace(p[0], p[1]);
        w = w.replaceFirst("^([a-z]{2,})our([a-z]*)$", "$1or$2");
        w = w.replaceFirst("^([a-z]{3,}[aeiouy])ses$", "$1sis");
        w = w.replaceFirst("^([a-z]{3,}[^aeiou])ies$", "$1y");
        w = w.replaceFirst("ys(e|es|ed|ing|er|ers)$", "yz$1");
        w = w.replaceFirst("^([a-z]{2,})is(e|es|ed|ing|ings|ation|ations|ational|ationally|able|ability|er|ers)$", "$1iz$2");
        w = w.replaceFirst("([aeiou])ll(ed|ing|er|ers)$", "$1l$2");
        w = w.replaceFirst("([a-z])(t|b)re(s|d)?$", "$1$2er$3").replaceFirst("vre(s|d)?$", "ver$1");
        w = w.replaceFirst("ogue(s)?$", "og$1");
        w = w.replaceFirst("^(de|of)fence(s)?$", "$1fense$2").replaceFirst("^licence(s|d)?$", "license$1");
        return w;
    }

    private static final String[] GREEK = { "alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta", "iota", "kappa", "lambda", "mu",
            "nu", "xi", "omicron", "pi", "rho", "sigma", "sigma", "tau", "upsilon", "phi", "chi", "psi", "omega" };

    /** Greek letters by name, so "A\u03b2" is "abeta" and "\u03b1-synuclein" is "alpha synuclein" (as logic.js). */
    private static String greek(String t) {
        StringBuilder b = null;
        for (int i = 0; i < t.length(); i++) {
            char c = t.charAt(i);
            String name = null;
            if (c >= '\u03b1' && c <= '\u03c9') name = GREEK[c - '\u03b1'];
            else if (c == '\u03d0') name = "beta"; else if (c == '\u03d1') name = "theta"; else if (c == '\u03d5') name = "phi"; else if (c == '\u03f5') name = "epsilon";
            if (name != null && b == null) b = new StringBuilder(t.substring(0, i));
            if (b != null) { if (name != null) b.append(name); else b.append(c); }
        }
        return b == null ? t : b.toString();
    }

    static List<String> canonWords(String s) {
        String t = Normalizer.normalize(s == null ? "" : s, Normalizer.Form.NFKD).replaceAll("[̀-ͯ]", "");
        t = t.toLowerCase(Locale.ROOT).replaceAll("[‘’ʼ`´]", "'").replaceAll("'s\\b", "").replace("'", "");
        t = greek(t);
        t = t.replaceAll("[^a-z0-9]+", " ").trim();
        List<String> out = new ArrayList<String>();
        if (t.isEmpty()) return out;
        for (String w : t.split(" ")) out.add(canonWord(w));
        return out;
    }

    private static String join(List<String> words) {
        StringBuilder b = new StringBuilder();
        for (String w : words) { if (b.length() > 0) b.append(' '); b.append(w); }
        return b.toString();
    }

    /** The text to look in: " word word " (padded). */
    static String canon(String s) { return " " + join(canonWords(s)) + " "; }

    private static final String[] SHORT_ENDINGS = { "s", "es", "al", "l", "ic" };

    static boolean hasPhrase(String text, String kw) {
        if (kw == null || kw.isEmpty()) return false;
        String lastWord = kw.substring(kw.lastIndexOf(' ') + 1);
        boolean isLong = lastWord.length() >= 5;
        if (isLong && lastWord.endsWith("e")) { kw = kw.substring(0, kw.length() - 1); lastWord = lastWord.substring(0, lastWord.length() - 1); }
        String needle = " " + kw;
        int from = 0;
        while (true) {
            int i = text.indexOf(needle, from);
            if (i < 0) return false;
            int end = i + needle.length();
            if (end < text.length() && text.charAt(end) == ' ') return true;
            int stop = text.indexOf(' ', end);
            String rest = text.substring(Math.min(end, text.length()), stop < 0 ? text.length() : stop);
            if (isLong) return true;
            for (String e : SHORT_ENDINGS) if (e.equals(rest)) return true;
            from = i + 1;
        }
    }

    /** Concepts by name (folded), each a list of keywords. */
    static Map<String, List<String>> conceptMap(Map<String, List<String>> concepts) {
        Map<String, List<String>> map = new HashMap<String, List<String>>();
        if (concepts == null) return map;
        // names that are the same in canonical words share their keywords (merged, as logic.js)
        for (Map.Entry<String, List<String>> e : concepts.entrySet()) {
            String k = join(canonWords(e.getKey()));
            List<String> list = map.get(k);
            if (list == null) { list = new ArrayList<String>(); map.put(k, list); }
            if (e.getValue() != null) for (String w : e.getValue()) if (w != null && !w.trim().isEmpty() && !list.contains(w)) list.add(w);
        }
        return map;
    }

    // ---- aliases: other names of a keyword (AD for Alzheimer's disease), looked for with it, as logic.js. Set from the
    // library's keyword_aliases: [{ name, aliases: [...] }].
    private static volatile Map<String, List<String>> aliases = new HashMap<String, List<String>>();

    /** families: each a list, the main name first, then its aliases (Feed reads them from the library). */
    static void setAliases(List<List<String>> families) {
        Map<String, List<String>> map = new HashMap<String, List<String>>();
        if (families != null) for (List<String> fam : families) {
            if (fam == null || fam.isEmpty()) continue;
            for (String x : fam) if (x != null && !x.trim().isEmpty() && !map.containsKey(key(x))) map.put(key(x), fam);
        }
        aliases = map;
    }

    private static String key(String w) { return w.trim().toLowerCase(Locale.ROOT); }

    /** A short name in capitals (AD, MCI): an alias looked for as a whole word with these capitals. */
    static boolean isAcronym(String w) { return w.trim().matches("[A-Z][A-Z0-9]{1,5}"); }

    /** A keyword and its aliases; an alias in capitals is marked \u0002 (a whole word, with its capitals). */
    private static List<String> family(String w) {
        List<String> fam = aliases.get(key(w)), out = new ArrayList<String>();
        if (fam == null) { out.add(w); return out; }
        for (String x : fam) out.add(!x.equals(fam.get(0)) && isAcronym(x) ? "\u0002" + x.trim() : x);
        return out;
    }

    private static List<String> wordsOf(String part, Map<String, List<String>> map) {
        List<String> out = new ArrayList<String>();
        for (String w : wordsOnly(part, map)) for (String x : family(w)) if (!out.contains(x)) out.add(x);
        return out;
    }

    /** An alternative found in the text: canonical words, or (\u0001) a short name in capitals as a whole word. */
    static boolean found(String raw, String t, String a) {
        if (!a.startsWith("\u0001")) return hasPhrase(t, a);
        String word = a.substring(1);
        if (!raw.matches("(?s).*[A-Z].*")) return t.contains(" " + word.toLowerCase(Locale.ROOT) + " ");
        return java.util.regex.Pattern.compile("(^|[^A-Za-z0-9])" + java.util.regex.Pattern.quote(word) + "([^A-Za-z0-9]|$)").matcher(raw).find();
    }

    private static List<String> wordsOnly(String part, Map<String, List<String>> map) {
        List<String> words = new ArrayList<String>();
        if (part.startsWith("@")) {
            // a Concept inside a Concept counts once (one level), as logic.js
            List<String> c = map.get(join(canonWords(part.substring(1))));
            if (c != null) for (String w : c) {
                w = w.trim();
                if (w.startsWith("@")) {
                    List<String> inner = map.get(join(canonWords(w.substring(1))));
                    if (inner != null) for (String x : inner) { x = x.trim(); if (!x.isEmpty() && !x.startsWith("@") && !words.contains(x)) words.add(x); }
                } else if (!w.isEmpty() && !words.contains(w)) words.add(w);
            }
        } else {
            words.add(part);
        }
        return words;
    }

    /**
     * A keyword's forms to look for, in canonical words: a plural keyword also finds the singular (neurons: neuron), and in
     * a phrase each word but the last may also carry an s (alzheimer disease: alzheimers disease). As logic.js.
     */
    static List<String> keyForms(String w) {
        if (w.startsWith("\u0002")) { List<String> one = new ArrayList<String>(); one.add("\u0001" + w.substring(1)); return one; }
        List<String> words = canonWords(w), out = new ArrayList<String>();
        if (words.isEmpty()) return out;
        String last = words.get(words.size() - 1);
        if (last.length() >= 5 && last.endsWith("s") && !last.matches(".*(ss|us|is|os|ys)$")) words.set(words.size() - 1, last.substring(0, last.length() - 1));
        out.add(join(words));
        for (int i = 0; i < words.size() - 1 && i < 3; i++) {
            if (words.get(i).length() < 4 || words.get(i).endsWith("s")) continue;
            for (String f : new ArrayList<String>(out)) {
                String[] ws = f.split(" ");
                ws[i] = ws[i] + "s";
                StringBuilder b = new StringBuilder();
                for (String x : ws) { if (b.length() > 0) b.append(' '); b.append(x); }
                out.add(b.toString());
            }
        }
        return out;
    }

    /** A compiled logic: for each group, its parts, each a list of alternatives in canonical words. */
    static final class Rule {
        final List<String> lines = new ArrayList<String>();
        final List<List<List<String>>> groups = new ArrayList<List<List<String>>>();
        final Map<String, List<String>> map;

        Rule(Map<String, List<String>> map) { this.map = map; }

        boolean isEmpty() {
            for (List<List<String>> g : groups) if (!g.isEmpty()) return false;
            return true;
        }

        /** The indexes of the groups that match the text. */
        List<Integer> matched(String text) {
            String t = canon(text);   // canon of a canonical text is the same text
            String raw = text == null ? "" : text;
            List<Integer> out = new ArrayList<Integer>();
            for (int gi = 0; gi < groups.size(); gi++) {
                List<List<String>> parts = groups.get(gi);
                if (parts.isEmpty()) continue;
                boolean ok = true;
                for (List<String> alts : parts) {
                    boolean any = false;
                    for (String a : alts) if (found(raw, t, a)) { any = true; break; }
                    if (!any) { ok = false; break; }
                }
                if (ok) out.add(gi);
            }
            return out;
        }

        boolean matches(String text) { return !matched(text).isEmpty(); }

        /** The keywords (as typed, or a Concept's own) that made the paper come through. */
        List<String> words(String text) {
            String t = canon(text), raw = text == null ? "" : text;
            List<String> out = new ArrayList<String>();
            for (int gi : matched(text)) {
                for (String p : lines.get(gi).split(",")) {
                    p = p.trim();
                    if (p.isEmpty()) continue;
                    for (String w : wordsOf(p, map)) {
                        boolean hit = false;
                        for (String f : keyForms(w)) if (found(raw, t, f)) { hit = true; break; }
                        // an alias found: the keyword's main name
                        String shown = w.startsWith("\u0002") ? w.substring(1) : w;
                        List<String> fam = aliases.get(key(shown));
                        if (fam != null) shown = fam.get(0);
                        if (hit && !out.contains(shown)) out.add(shown);
                    }
                }
            }
            return out;
        }
    }

    static Rule compile(List<String> groups, Map<String, List<String>> concepts) {
        Rule r = new Rule(conceptMap(concepts));
        for (String g : groups) {
            String line = g == null ? "" : g.trim();
            if (line.isEmpty()) continue;
            List<List<String>> parts = new ArrayList<List<String>>();
            for (String p : line.split(",")) {
                p = p.trim();
                if (p.isEmpty()) continue;
                List<String> alts = new ArrayList<String>();
                for (String w : wordsOf(p, r.map)) for (String c : keyForms(w)) if (!c.isEmpty() && !alts.contains(c)) alts.add(c);
                parts.add(alts);
            }
            r.lines.add(line);
            r.groups.add(parts);
        }
        return r;
    }

    // ---- for OpenAlex: the same logic as a search, with the British and American spelling of each word

    private static final Map<String, String> BRIT_WORDS = new HashMap<String, String>();
    private static final String[][] BRIT_START = { { "hem", "haem" }, { "anem", "anaem" }, { "esoph", "oesoph" }, { "estr", "oestr" },
            { "fet", "foet" }, { "pediat", "paediat" }, { "orthoped", "orthopaed" }, { "leukem", "leukaem" }, { "ischem", "ischaem" },
            { "anesth", "anaesth" }, { "gynec", "gynaec" }, { "celiac", "coeliac" }, { "sulf", "sulph" } };

    static {
        String[] pairs = { "color", "colour", "behavior", "behaviour", "tumor", "tumour", "favor", "favour", "flavor", "flavour", "honor", "honour",
                "humor", "humour", "labor", "labour", "neighbor", "neighbour", "odor", "odour", "rumor", "rumour", "vapor", "vapour", "vigor", "vigour",
                "harbor", "harbour", "armor", "armour", "rigor", "rigour", "endeavor", "endeavour", "aging", "ageing", "gray", "grey", "program", "programme",
                "aluminum", "aluminium", "mold", "mould", "center", "centre", "liter", "litre", "meter", "metre", "fiber", "fibre", "caliber", "calibre",
                "theater", "theatre", "analog", "analogue", "catalog", "catalogue", "dialog", "dialogue", "defense", "defence", "offense", "offence",
                "license", "licence", "edema", "oedema", "diarrhea", "diarrhoea" };
        for (int i = 0; i < pairs.length; i += 2) BRIT_WORDS.put(pairs[i], pairs[i + 1]);
    }

    static String britWord(String w) {
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("^(.*?)(s|ed|ing)?$").matcher(w);
        m.matches();
        String stem = m.group(1), end = m.group(2) == null ? "" : m.group(2);
        if (BRIT_WORDS.containsKey(w)) return BRIT_WORDS.get(w);
        if (BRIT_WORDS.containsKey(stem)) return BRIT_WORDS.get(stem) + end;
        if (w.matches("^(hemi|hemp|hemlock|hemming|fetch|fetish|feta|fetter|fetid).*")) return w;
        for (String[] p : BRIT_START) if (w.startsWith(p[0])) return p[1] + w.substring(p[0].length());
        String r = w.replaceFirst("^([a-z]{2,})iz(e|es|ed|ing|ings|ation|ations|ational|ationally|able|ability|er|ers)$", "$1is$2").replaceFirst("yz(e|es|ed|ing|er|ers)$", "ys$1");
        java.util.regex.Matcher l = java.util.regex.Pattern.compile("([aeiou])l(ed|ing|er|ers)$").matcher(r);
        if (l.find() && r.substring(0, r.length() - l.group(2).length()).matches(".*(model|label|signal|travel|cancel|fuel|counsel|channel|tunnel|level)$")) {
            r = r.substring(0, l.start()) + l.group(1) + "ll" + l.group(2);
        }
        return r;
    }

    private static String quoted(String w) { return "\"" + w.replace("\"", "") + "\""; }

    static List<String> spellings(String kw) {
        if (kw.startsWith("\u0002")) kw = kw.substring(1);
        List<String> words = canonWords(kw), out = new ArrayList<String>();
        List<String> brit = new ArrayList<String>();
        for (String w : words) brit.add(britWord(w));
        String typed = kw.trim().toLowerCase(Locale.ROOT).replace("\"", "");
        for (String v : new String[] { typed, join(words), join(brit) }) if (!v.isEmpty() && !out.contains(v)) out.add(v);
        return out;
    }

    /** The groups as an OpenAlex search; "" when longer than OpenAlex takes (then every paper comes and is checked here). */
    static String search(List<String> groups, Map<String, List<String>> concepts) {
        Map<String, List<String>> map = conceptMap(concepts);
        StringBuilder q = new StringBuilder();
        for (String g : groups) {
            List<String> parts = new ArrayList<String>();
            for (String p : (g == null ? "" : g).split(",")) {
                p = p.trim();
                if (p.isEmpty()) continue;
                List<String> alts = new ArrayList<String>();
                for (String w : wordsOf(p, map)) for (String v : spellings(w)) if (!alts.contains(v)) alts.add(v);
                if (alts.isEmpty()) continue;
                if (alts.size() == 1) { parts.add(quoted(alts.get(0))); continue; }
                StringBuilder one = new StringBuilder("(");
                for (int i = 0; i < alts.size(); i++) { if (i > 0) one.append(" OR "); one.append(quoted(alts.get(i))); }
                parts.add(one.append(')').toString());
            }
            if (parts.isEmpty()) continue;
            String one;
            if (parts.size() == 1) one = parts.get(0);
            else {
                StringBuilder b = new StringBuilder("(");
                for (int i = 0; i < parts.size(); i++) { if (i > 0) b.append(" AND "); b.append(parts.get(i)); }
                one = b.append(')').toString();
            }
            if (q.length() > 0) q.append(" OR ");
            q.append(one);
        }
        return q.length() > 3000 ? "" : q.toString();
    }
}
