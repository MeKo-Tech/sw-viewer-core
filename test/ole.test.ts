// OLE2 compound-file reader against small synthetic files built here, plus an optional
// check of real SolidWorks 2011 parts (SW_OLE2_FIXTURES: a folder with *.SLDPRT and the
// build_results_2011.json of blussyya/sldprt-research-dump "test files new").

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { deflateSync } from "node:zlib";
import {
  containerKind,
  containerVersion,
  MAX_ENTRY_SIZE,
  openSwContainer,
  readOptionalEntry,
  SwContainerError,
} from "../src/container.ts";
import { signedVolume } from "../src/displayMesh.ts";
import { parseSwFile } from "../src/parse.ts";

const SECTOR = 512;
const MINI = 64;
const CUTOFF = 4096;
const END = 0xfffffffe;
const FREE = 0xffffffff;
const FATSECT = 0xfffffffd;

type Node =
  | { name: string; data: Uint8Array }
  | { name: string; children: Node[] };

interface Built {
  bytes: Uint8Array;
  /** First sector (FAT or mini FAT) of each stream, by path. */
  starts: Map<string, number>;
  fat: number[];
  /** File offset of FAT entry `i`. */
  fatOffset: (i: number) => number;
  /** File offset of directory entry `i`. */
  dirOffset: (i: number) => number;
  /** File offset of mini FAT entry `i`. */
  miniFatOffset: (i: number) => number;
}

/** Version 3 compound file (512-byte sectors). Siblings hang off the `right` pointer,
 *  which is a valid (if unbalanced) tree. Streams below 4096 bytes go to the mini stream. */
const buildOle = (tree: Node[]): Built => {
  interface Dir { name: string; type: number; left: number; right: number; child: number; start: number; size: number }
  const dirs: Dir[] = [{ name: "Root Entry", type: 5, left: FREE, right: FREE, child: FREE, start: END, size: 0 }];
  const streams: { dir: Dir; data: Uint8Array; path: string }[] = [];
  const add = (nodes: Node[], parent: Dir, prefix: string) => {
    let prev: Dir | undefined;
    for (const n of nodes) {
      const d: Dir = { name: n.name, type: "data" in n ? 2 : 1, left: FREE, right: FREE, child: FREE, start: END, size: 0 };
      const id = dirs.push(d) - 1;
      if (prev) prev.right = id;
      else parent.child = id;
      prev = d;
      const path = prefix + n.name;
      if ("data" in n) streams.push({ dir: d, data: n.data, path });
      else add(n.children, d, path + "/");
    }
  };
  add(tree, dirs[0], "");

  const sectors: Uint8Array[] = [];
  const fat: number[] = [];
  const allocate = (data: Uint8Array) => {
    if (!data.length) return END;
    const first = sectors.length;
    for (let o = 0; o < data.length; o += SECTOR) {
      const s = new Uint8Array(SECTOR);
      s.set(data.subarray(o, o + SECTOR));
      sectors.push(s);
      fat.push(sectors.length);
    }
    fat[fat.length - 1] = END;
    return first;
  };

  const starts = new Map<string, number>();
  const miniParts: Uint8Array[] = [];
  const miniFat: number[] = [];
  for (const s of streams) {
    s.dir.size = s.data.length;
    if (s.data.length >= CUTOFF) continue;
    if (!s.data.length) continue;
    const first = miniFat.length;
    for (let o = 0; o < s.data.length; o += MINI) {
      const m = new Uint8Array(MINI);
      m.set(s.data.subarray(o, o + MINI));
      miniParts.push(m);
      miniFat.push(miniFat.length + 1);
    }
    miniFat[miniFat.length - 1] = END;
    s.dir.start = first;
    starts.set(s.path, first);
  }
  for (const s of streams) {
    if (s.data.length >= CUTOFF) {
      s.dir.start = allocate(s.data);
      starts.set(s.path, s.dir.start);
    }
  }
  const miniStream = new Uint8Array(miniParts.length * MINI);
  miniParts.forEach((m, i) => miniStream.set(m, i * MINI));
  dirs[0].start = allocate(miniStream);
  dirs[0].size = miniStream.length;
  const miniFatBytes = new Uint8Array(Math.max(1, Math.ceil((miniFat.length * 4) / SECTOR)) * SECTOR).fill(0xff);
  miniFat.forEach((x, i) => new DataView(miniFatBytes.buffer).setUint32(4 * i, x, true));
  const miniFatStart = miniFat.length ? allocate(miniFatBytes) : END;

  const dirBytes = new Uint8Array(Math.ceil(dirs.length / 4) * 4 * 128);
  const dv = new DataView(dirBytes.buffer);
  dirs.forEach((d, i) => {
    const o = i * 128;
    for (let k = 0; k < d.name.length; k++) dv.setUint16(o + 2 * k, d.name.charCodeAt(k), true);
    dv.setUint16(o + 0x40, 2 * d.name.length + 2, true);
    dirBytes[o + 0x42] = d.type;
    dv.setUint32(o + 0x44, d.left, true);
    dv.setUint32(o + 0x48, d.right, true);
    dv.setUint32(o + 0x4c, d.child, true);
    dv.setUint32(o + 0x74, d.start, true);
    dv.setUint32(o + 0x78, d.size, true);
  });
  for (let i = dirs.length; i < dirBytes.length / 128; i++) {
    dv.setUint32(i * 128 + 0x44, FREE, true);
    dv.setUint32(i * 128 + 0x48, FREE, true);
    dv.setUint32(i * 128 + 0x4c, FREE, true);
  }
  const dirStart = allocate(dirBytes);

  let fatCount = 1;
  while (fatCount * (SECTOR / 4) < sectors.length + fatCount) fatCount++;
  const fatStart = sectors.length;
  for (let i = 0; i < fatCount; i++) {
    sectors.push(new Uint8Array(SECTOR));
    fat.push(FATSECT);
  }

  const header = new Uint8Array(SECTOR);
  const hv = new DataView(header.buffer);
  header.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  hv.setUint16(0x18, 0x3e, true);
  hv.setUint16(0x1a, 3, true);
  hv.setUint16(0x1c, 0xfffe, true);
  hv.setUint16(0x1e, 9, true);
  hv.setUint16(0x20, 6, true);
  hv.setUint32(0x2c, fatCount, true);
  hv.setUint32(0x30, dirStart, true);
  hv.setUint32(0x38, CUTOFF, true);
  hv.setUint32(0x3c, miniFatStart, true);
  hv.setUint32(0x40, miniFat.length ? Math.ceil((miniFat.length * 4) / SECTOR) : 0, true);
  hv.setUint32(0x44, END, true);
  for (let i = 0; i < 109; i++) hv.setUint32(0x4c + 4 * i, i < fatCount ? fatStart + i : FREE, true);

  const bytes = new Uint8Array(SECTOR * (1 + sectors.length));
  bytes.set(header);
  sectors.forEach((s, i) => bytes.set(s, SECTOR * (1 + i)));
  const fatOffset = (i: number) => SECTOR * (1 + fatStart) + 4 * i;
  const bv = new DataView(bytes.buffer);
  for (let i = 0; i < fatCount * (SECTOR / 4); i++) bv.setUint32(fatOffset(i), i < fat.length ? fat[i] : FREE, true);
  const dirOffset = (i: number) => SECTOR * (1 + dirStart) + 128 * i;
  const miniFatOffset = (i: number) => SECTOR * (1 + miniFatStart) + 4 * i;
  return { bytes, starts, fat, fatOffset, dirOffset, miniFatOffset };
};

const text = (s: string) => new TextEncoder().encode(s);
const pattern = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + 3) & 0xff);
const setU32 = (b: Uint8Array, at: number, value: number) =>
  new DataView(b.buffer, b.byteOffset).setUint32(at, value, true);

/** __ZLB payload as SolidWorks writes it: tag, blocks (sizes and zlib stream), 8 zero bytes. */
const ZLB_TAG = [0x23, 0x1d, 0xd5, 0x71, 0xda, 0x81, 0x48, 0xa2, 0xa8, 0x58, 0x98, 0xb2, 0x1b, 0x89, 0xef, 0x99];
const zlbBlock = (content: Uint8Array, declared = content.length) => {
  const z = deflateSync(content);
  const out = new Uint8Array(8 + z.length);
  setU32(out, 0, declared);
  setU32(out, 4, z.length);
  out.set(z, 8);
  return out;
};
const zlbStream = (...parts: Uint8Array[]) => new Uint8Array(Buffer.concat([Uint8Array.from(ZLB_TAG), ...parts]));
const zlbEnd = new Uint8Array(8);
const zlb = (content: Uint8Array, declared?: number) => zlbStream(zlbBlock(content, declared), zlbEnd);

const big = pattern(5000);
const small = text("mini stream content ".repeat(10));

describe("OLE2 container", () => {
  it("reads regular and mini streams with storage paths", async () => {
    const { bytes } = buildOle([
      { name: "Contents", children: [{ name: "Big", data: big }, { name: "Small", data: small }] },
      { name: "_MO_VERSION_4700", children: [{ name: "History", data: text("h") }] },
      { name: "Empty", data: new Uint8Array(0) },
    ]);
    assert.equal(containerKind(bytes), "ole2");
    const c = openSwContainer(bytes);
    assert.equal(c.kind, "ole2");
    assert.deepEqual(c.entries.map((e) => e.name), [
      "Contents/Big",
      "Contents/Small",
      "Empty",
      "_MO_VERSION_4700/History",
    ]);
    assert.deepEqual(await c.find("Contents/Big")!.read(), big);
    assert.deepEqual(await c.find("Small")!.read(), small);
    assert.equal((await c.find("Empty")!.read()).length, 0);
    assert.equal(containerVersion(c), 4700);
  });

  it("inflates __ZLB streams under the name without suffix", async () => {
    const content = text("display lists ".repeat(500));
    const plain = text("plain zlib ".repeat(50));
    const { bytes } = buildOle([
      { name: "Contents", children: [{ name: "DisplayLists__ZLB", data: zlb(content) }] },
      { name: "Legacy__ZLB", data: deflateSync(plain) },
    ]);
    const c = openSwContainer(bytes);
    assert.deepEqual(await c.find("Contents/DisplayLists")!.read(), content);
    // Without the SolidWorks header the reader falls back to plain zlib.
    assert.deepEqual(await c.find("Legacy")!.read(), plain);
  });

  it("rejects a __ZLB stream that inflates past its declared size", async () => {
    const { bytes } = buildOle([{ name: "Bomb__ZLB", data: zlb(new Uint8Array(100_000), 10) }]);
    await assert.rejects(openSwContainer(bytes).find("Bomb")!.read(), SwContainerError);
  });

  it("rejects a __ZLB stream declaring more than MAX_ENTRY_SIZE", async () => {
    const { bytes } = buildOle([{ name: "Huge__ZLB", data: zlb(text("x"), MAX_ENTRY_SIZE + 1) }]);
    await assert.rejects(openSwContainer(bytes).find("Huge")!.read(), /byte limit/);
  });

  const readZlb = (data: Uint8Array) =>
    openSwContainer(buildOle([{ name: "Contents", children: [{ name: "S__ZLB", data }] }]).bytes).find("Contents/S")!.read();

  it("reads no more than the caller's limit", async () => {
    const zeros = new Uint8Array(1 << 20);
    const content = [
      ["Plain", pattern(5000)],
      ["OneBlock__ZLB", zlb(zeros)],
      ["Blocks__ZLB", zlbStream(...Array.from({ length: 64 }, () => zlbBlock(zeros)))],
      // Without block headers the size shows only while inflating.
      ["NoHeader__ZLB", deflateSync(zeros)],
    ] as const;
    const c = openSwContainer(buildOle(content.map(([name, data]) => ({ name, data }))).bytes);
    for (const name of ["Plain", "OneBlock", "Blocks", "NoHeader"]) {
      const e = c.find(name)!;
      if (name !== "Plain") assert.ok(e.size < 100_000, name);
      await assert.rejects(e.read(e.size - 1), SwContainerError, name);
      const limit = name === "Plain" ? 4999 : 100_000;
      await assert.rejects(e.read(limit), SwContainerError, name);
      assert.equal(await readOptionalEntry(e, limit), undefined, name);
      assert.equal((await readOptionalEntry(e, 64 << 20))?.length, name === "Plain" ? 5000 : name === "Blocks" ? 64 << 20 : 1 << 20, name);
    }
  });

  it("takes an oversized XML stream for absent", async () => {
    const xml = text(`<Keywords><Configuration id="0" Name="Default"/><Extrusion id="24" Name="Boss1"/></Keywords>`);
    const part = (mb: number) => {
      const spaces = new Uint8Array(1 << 20).fill(32);
      const data = zlbStream(zlbBlock(xml), ...Array.from({ length: mb }, () => zlbBlock(spaces)), zlbEnd);
      return buildOle([
        { name: "Contents", children: [{ name: "Config-0-Partition", data: text("x") }] },
        { name: "swXmlContents", children: [{ name: "KeyWords__ZLB", data }] },
      ]).bytes;
    };
    assert.equal((await parseSwFile(part(1))).features?.length, 1);
    assert.equal((await parseSwFile(part(16))).features, undefined);
  });

  it("joins the blocks of a __ZLB stream", async () => {
    const blocks = [pattern(1 << 20), pattern(70_000).reverse(), text("last")];
    for (let n = 1; n <= blocks.length; n++) {
      const content = new Uint8Array(Buffer.concat(blocks.slice(0, n)));
      const packed = blocks.slice(0, n).map((b) => zlbBlock(b));
      assert.deepEqual(await readZlb(zlbStream(...packed, zlbEnd)), content, `${n} blocks`);
      assert.deepEqual(await readZlb(zlbStream(...packed)), content, `${n} blocks without the zero sizes`);
    }
    // What follows the zero sizes is not content.
    assert.deepEqual(await readZlb(zlbStream(zlbBlock(small), zlbEnd, text("junk"))), small);
    assert.equal((await readZlb(zlbStream(zlbEnd))).length, 0);
  });

  it("rejects truncated and inconsistent __ZLB blocks instead of dropping them", async () => {
    const first = zlbBlock(big);
    const second = zlbBlock(small);
    for (const [data, message] of [
      [zlbStream(first, second.subarray(0, second.length - 1)), /truncated/],
      [zlbStream(first, second.subarray(0, 8)), /truncated/],
      [zlbStream(first, second.subarray(0, 5)), /truncated/],
      [zlbStream(first, zlbBlock(small, small.length + 1), zlbEnd), /of its declared/],
      [zlbStream(first, zlbBlock(small, small.length - 1), zlbEnd), /more than its declared/],
      [zlbStream(first, zlbBlock(small, 0), zlbEnd), /block of 0 bytes/],
      [zlbStream(first, Uint8Array.of(9, 0, 0, 0, 0, 0, 0, 0), second, zlbEnd), /compressed to 0/],
      [zlbStream(first, Uint8Array.of(4, 0, 0, 0, 4, 0, 0, 0, 1, 2, 3, 4), zlbEnd), /could not inflate/],
    ] as const) {
      await assert.rejects(readZlb(data), (e: unknown) => e instanceof SwContainerError && message.test(e.message), String(message));
    }
  });

  it("limits the total size and the number of __ZLB blocks before inflating any", async () => {
    const first = zlbBlock(big);
    await assert.rejects(readZlb(zlbStream(first, zlbBlock(small, MAX_ENTRY_SIZE - big.length + 1), zlbEnd)), /byte limit/);
    // 100,000 tiny blocks: valid, but each would start an inflater.
    const tiny = zlbBlock(text("x"));
    const t0 = performance.now();
    await assert.rejects(readZlb(zlbStream(...new Array<Uint8Array>(100_000).fill(tiny), zlbEnd)), /blocks/);
    assert.ok(performance.now() - t0 < 2000, "took too long");
  });

  it("detects a cycle in a FAT chain", async () => {
    const built = buildOle([{ name: "Big", data: big }]);
    const first = built.starts.get("Big")!;
    setU32(built.bytes, built.fatOffset(first + 1), first);
    await assert.rejects(openSwContainer(built.bytes).find("Big")!.read(), /cycle/);
  });

  it("detects a cycle in a mini FAT chain", async () => {
    const built = buildOle([{ name: "Small", data: small }]);
    setU32(built.bytes, built.miniFatOffset(1), 0);
    await assert.rejects(openSwContainer(built.bytes).find("Small")!.read(), /cycle/);
  });

  it("rejects a sector index outside the FAT", async () => {
    const built = buildOle([{ name: "Big", data: big }]);
    const first = built.starts.get("Big")!;
    setU32(built.bytes, built.fatOffset(first), 0x00ffffff);
    await assert.rejects(openSwContainer(built.bytes).find("Big")!.read(), /outside the table/);
  });

  it("survives a cycle in the directory tree", () => {
    const built = buildOle([{ name: "A", data: text("a") }, { name: "B", data: text("b") }]);
    // Entry 2 (B) points back to entry 1 (A) as its right sibling.
    setU32(built.bytes, built.dirOffset(2) + 0x48, 1);
    const c = openSwContainer(built.bytes);
    assert.deepEqual(c.entries.map((e) => e.name), ["A", "B"]);
  });

  it("rejects a header with an unsupported sector size", () => {
    const { bytes } = buildOle([{ name: "A", data: text("a") }]);
    bytes[0x1e] = 20;
    assert.throws(() => openSwContainer(bytes), SwContainerError);
  });

  it("parses a synthetic legacy part end to end", async () => {
    const n = 3;
    const face = new Uint8Array(16 + 4 + 2 * (16 + 12 * n));
    const v = new DataView(face.buffer);
    const header = (at: number, itemSize: number, kind: number, count: number) => {
      [itemSize, kind, 2, count].forEach((x, i) => v.setUint32(at + 4 * i, x, true));
    };
    header(0, 4, 8, 1);
    v.setUint32(16, n, true);
    header(20, 12, 100, n);
    [0, 0, 0, 0.01, 0, 0, 0, 0.01, 0].forEach((x, i) => v.setFloat32(36 + 4 * i, x, true));
    header(36 + 12 * n, 12, 100, n);
    const { bytes } = buildOle([
      {
        name: "Contents",
        children: [
          { name: "Config-0-Partition", data: text("p") },
          { name: "DisplayLists__ZLB", data: zlb(face) },
        ],
      },
    ]);
    const r = await parseSwFile(bytes);
    assert.equal(r.kind, "part");
    assert.equal(r.meshes.length, 1);
    assert.equal(r.meshes[0].indices.length, 3);
    assert.equal(r.meshes[0].positions[3], 10);
  });
});

/** Coarsest tessellation in the SolidWorks 2011 set (torus) is about 0.5 %. */
const OLE2_TOLERANCE = 0.015;
const ole2Dir = process.env.SW_OLE2_FIXTURES;
const ole2Truth = ole2Dir && ["build_results_2011.json", "build_results.json"].map((f) => join(ole2Dir, f)).find(existsSync);

describe("SolidWorks 2011 parts (OLE2)", { skip: !ole2Truth && "SW_OLE2_FIXTURES not set" }, () => {
  const truth: Record<string, { volume_mm3: number; face_count: number }> = ole2Truth
    ? JSON.parse(readFileSync(ole2Truth, "utf8")).results
    : {};
  const files = ole2Dir ? readdirSync(ole2Dir).filter((f) => /\.sldprt$/i.test(f)) : [];
  for (const file of files) {
    const name = file.replace(/\.sldprt$/i, "");
    it(name, async () => {
      const bytes = new Uint8Array(readFileSync(join(ole2Dir!, file)));
      assert.equal(containerKind(bytes), "ole2");
      const r = await parseSwFile(bytes);
      assert.equal(r.kind, "part");
      assert.equal(r.version, 4700);
      assert.ok(r.preview && r.preview[1] === 0x50, "PNG thumbnail present");
      assert.equal(r.meshes.length, 1);
      const expected = truth[name];
      if (!expected) return;
      assert.equal(r.meshes[0].faceRanges?.length, expected.face_count);
      const deviation = signedVolume(r.meshes[0]) / expected.volume_mm3 - 1;
      assert.ok(Math.abs(deviation) < OLE2_TOLERANCE, `volume deviates ${(deviation * 100).toFixed(2)} %`);
    });
  }
});

describe("OLE2 container limits", () => {
  const nested = (depth: number, leaf: Node): Node => {
    let n = leaf;
    for (let i = 0; i < depth; i++) n = { name: "S", children: [n] };
    return n;
  };

  it("keeps streams 32 storages deep and skips deeper ones quickly", () => {
    const { bytes } = buildOle([nested(32, { name: "Deep32", data: text("a") }), { name: "Top", data: text("c") }]);
    assert.deepEqual(openSwContainer(bytes).entries.map((e) => e.name), ["S/".repeat(32) + "Deep32", "Top"]);

    // 10000 storages with 31-character names, each holding a stream and the next
    // storage: the sibling chain Top, stream, storage, stream, storage, ... is rewired so
    // every storage's child is the following stream. Without the depth cap each stream
    // path is built and upper-cased at full length, quadratic in the depth.
    const n = 10_000;
    const name = "N".repeat(31);
    const nodes: Node[] = [{ name: "Top", data: text("c") }];
    for (let i = 0; i < n; i++) nodes.push({ name: "s" + i, data: text("x") }, { name, children: [] });
    const flat = buildOle(nodes);
    // Directory ids: 0 root, 1 Top, then stream 2+2i and storage 3+2i.
    for (let i = 0; i < n - 1; i++) {
      const storage = 3 + 2 * i;
      setU32(flat.bytes, flat.dirOffset(storage) + 0x48, FREE);
      setU32(flat.bytes, flat.dirOffset(storage) + 0x4c, storage + 1);
    }
    const t0 = performance.now();
    const c = openSwContainer(flat.bytes);
    assert.ok(performance.now() - t0 < 1000, "took too long");
    const names = c.entries.map((e) => e.name);
    assert.equal(names.length, 1 + 33);
    assert.ok(names.includes("Top") && names.includes("s0") && names.includes(`${name}/`.repeat(32) + "s32"));
  });
});
