// My PC search (src/build/search.ts) and the fit checks between entered parts (src/build/compat.ts).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildIssues, memoryTypesOf, normalizeSocket, searchFilter, socketOf } from "../../src/build/compat.ts";
import { searchLocal, toEntries } from "../../src/build/search.ts";
import type { Part } from "../../src/build/types.ts";

const ram = (name: string, ddr: string, kit: string, total: string): Part =>
  ({ id: name + ddr + kit, name, subtitle: `${ddr} · ${kit} · CL16`, specs: [["Type", ddr.slice(0, 4)], ["Kit", kit], ["Total", total]] });
const board = (name: string, socket: string): Part => ({ id: name, name, subtitle: socket, specs: [["Socket", socket], ["Form factor", "ATX"]] });
const cpu = (name: string, arch: string): Part => ({ id: name, name, subtitle: arch, specs: [["Microarchitecture", arch]] });

const KITS = [
  ram("Corsair Vengeance 8 GB", "DDR3-1600", "2×4 GB", "8 GB"),
  ram("Corsair Vengeance 16 GB", "DDR3-1600", "2×8 GB", "16 GB"),
  ram("Corsair Vengeance LPX 8 GB", "DDR4-3200", "2×4 GB", "8 GB"),
  ram("Corsair Vengeance LPX 16 GB", "DDR4-3200", "2×8 GB", "16 GB"),
  ram("Corsair Vengeance LPX 32 GB", "DDR4-3600", "2×16 GB", "32 GB"),
  ram("Corsair Vengeance 16 GB", "DDR5-5200", "2×8 GB", "16 GB"),
];
const names = (q: string, parts = KITS) => searchLocal(toEntries(parts), q).map((e) => `${e.part.name} ${e.part.subtitle.split(" · ")[0]}`);

describe("My PC search", () => {
  it("matches sizes and numbers as whole words: '16 GB' isn't DDR3-1600, CL16 or 2×16 GB", () => {
    const hits = names("vengeance 16 GB");
    assert.ok(hits.length && hits.every((h) => / 16 GB /.test(h)), hits.join("; "));
    assert.deepEqual(names("vengeance 16gb"), hits, "with or without the space");
  });

  it("puts current kits before DDR3 ones with the same name", () => {
    const hits = names("vengeance 16 GB");
    assert.equal(hits.at(-1), "Corsair Vengeance 16 GB DDR3-1600");
  });

  it("still finds model numbers by their start (5600 -> 5600X) and kits by size (2x16)", () => {
    const cpus = [cpu("AMD Ryzen 5 5600X", "Zen 3"), cpu("AMD Ryzen 5 5600X3D", "Zen 3"), cpu("AMD Ryzen 5 3600", "Zen 2")];
    assert.deepEqual(names("ryzen 5600", cpus).map((n) => n.split(" Zen")[0]), ["AMD Ryzen 5 5600X", "AMD Ryzen 5 5600X3D"]);
    assert.deepEqual(names("2x16"), ["Corsair Vengeance LPX 32 GB DDR4-3600"]);
  });

  it("falls back to a loose match rather than finding nothing", () => {
    assert.ok(names("x3d", [cpu("AMD Ryzen 7 7800X3D", "Zen 4")]).length === 1);
  });
});

describe("My PC fit checks", () => {
  const b550 = board("MSI MAG B550 TOMAHAWK", "AM4");

  it("reads sockets from search results, typed entries and CPU architectures", () => {
    assert.equal(normalizeSocket("AMD Socket AM4"), "AM4");
    assert.equal(normalizeSocket("LGA 1700"), "LGA1700");
    assert.equal(normalizeSocket("Intel Socket 1851"), "LGA1851");
    assert.equal(socketOf("cpu", cpu("AMD Ryzen 7 7800X3D", "Zen 4")), "AM5");
    assert.equal(socketOf("cpu", cpu("Intel Core i5-14400F", "Raptor Lake Refresh")), "LGA1700");
    assert.equal(socketOf("cpu", cpu("AMD Ryzen Threadripper 3970X", "Zen 2")), null, "not a desktop socket");
    assert.deepEqual(memoryTypesOf("motherboard", board("MSI PRO B760M-A DDR4", "LGA1700")), ["DDR4"]);
    assert.deepEqual(memoryTypesOf("motherboard", board("MSI PRO B760M-A WIFI", "LGA1700")), ["DDR5"]);
  });

  it("shows only kits that fit the board, and only CPUs for its socket", () => {
    const f = searchFilter("ram", { motherboard: [b550] })!;
    assert.deepEqual(KITS.filter(f.keep).map((k) => k.subtitle.slice(0, 4)), ["DDR4", "DDR4", "DDR4"]);
    assert.match(f.note, /DDR4 kits, which fit your MSI MAG B550 TOMAHAWK/);
    const c = searchFilter("cpu", { motherboard: [b550] })!;
    assert.equal(c.keep(cpu("AMD Ryzen 7 5800X3D", "Zen 3")), true);
    assert.equal(c.keep(cpu("AMD Ryzen 7 7800X3D", "Zen 4")), false);
    assert.equal(c.keep(cpu("Some CPU", "Unknown")), true, "can't tell: kept");
  });

  it("narrows boards to the CPU's socket and the memory's type", () => {
    const f = searchFilter("motherboard", { cpu: [cpu("AMD Ryzen 5 5600X", "Zen 3")], ram: [KITS[3]] })!;
    assert.equal(f.keep(b550), true);
    assert.equal(f.keep(board("ASUS PRIME B650-PLUS", "AM5")), false);
    assert.equal(searchFilter("motherboard", {}), null);
  });

  it("flags entered parts that can't work together", () => {
    assert.deepEqual(buildIssues({ motherboard: [b550], cpu: [cpu("AMD Ryzen 5 5600X", "Zen 3")], ram: [KITS[3]] }), []);
    const issues = buildIssues({ motherboard: [b550], cpu: [cpu("AMD Ryzen 7 7800X3D", "Zen 4")], ram: [KITS[5]] });
    assert.equal(issues.length, 2);
    assert.match(issues[0], /AM5 CPU, but the MSI MAG B550 TOMAHAWK is an AM4 board/);
    assert.match(issues[1], /is DDR5, but the MSI MAG B550 TOMAHAWK takes DDR4/);
  });
});
