package io.github.sourena_s.tesseract;

import static org.junit.Assert.assertEquals;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.Test;

/** Logic.java against web-tests/fixtures/logic-cases.txt, the same cases js/logic.js is tested with. */
public class LogicTest {

    static File cases() {
        File f = new File("../web-tests/fixtures/logic-cases.txt");
        return f.exists() ? f : new File("web-tests/fixtures/logic-cases.txt");
    }

    @Test
    public void sharedCases() throws Exception {
        Map<String, List<String>> concepts = new LinkedHashMap<String, List<String>>();
        List<List<String>> aliasFamilies = new ArrayList<List<String>>();
        Logic.setAliases(aliasFamilies);
        int n = 0;
        for (String line : Files.readAllLines(cases().toPath(), StandardCharsets.UTF_8)) {
            if (line.trim().isEmpty() || line.startsWith("#")) continue;
            String[] f = line.split("\t", -1);
            if ("alias".equals(f[0])) {
                List<String> fam = new ArrayList<String>();
                fam.add(f[1]);
                fam.addAll(Arrays.asList(f[2].split("\\|")));
                aliasFamilies.add(fam);
                Logic.setAliases(aliasFamilies);
            } else if ("concept".equals(f[0])) concepts.put(f[1], Arrays.asList(f[2].split("\\|")));
            else if ("canon".equals(f[0])) assertEquals("canon " + f[1], f[2], Logic.canon(f[1]).trim());
            else if ("match".equals(f[0])) {
                List<Integer> m = Logic.compile(Arrays.asList(f[1].split(" \\|\\| ")), concepts).matched(f[2]);
                StringBuilder b = new StringBuilder();
                for (int i : m) { if (b.length() > 0) b.append(','); b.append(i); }
                assertEquals("match " + f[1] + " in " + f[2], f[3], b.length() == 0 ? "-" : b.toString());
            } else if ("search".equals(f[0])) {
                assertEquals("search " + f[1], f[2], Logic.search(Arrays.asList(f[1].split(" \\|\\| ")), concepts));
            }
            n++;
        }
        if (n < 10) throw new AssertionError("too few cases read: " + n);
    }

    static List<String> list(String... s) { return new ArrayList<String>(Arrays.asList(s)); }
}
