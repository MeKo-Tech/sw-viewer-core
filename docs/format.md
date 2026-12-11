# SolidWorks display mesh: format notes

The viewer reads SolidWorks display geometry and thumbnails. The original part
format notes come from inspecting `MeKo-Tech/Solidworks-File-Decoder/testdaten`
and comparing the mesh volume with the SolidWorks reference. The audit below
lists the additional parts and assemblies inspected. The parser uses first-party
format research and code.

## File versions

The number `n` in the entry name `_MO_VERSION_<n>` says which SolidWorks wrote the file.
It is not a release year:

| `n` | Container | Seen in |
| ---: | --- | --- |
| 4700 | OLE2 | 25 parts from SolidWorks 2011 |
| 7000 | OLE2 | 1 part |
| 15000 | ZIP-like | 13 parts of `testdaten`, last saved September 2022 to May 2023 |
| 17000 | ZIP-like | 6 parts (Mechanical Clamp, below) |
| 19000 | ZIP-like | 15 parts of `testdaten` and the CAD-Viewer-Projekt files, last saved 2026 |

So the samples only show that the container changed somewhere between 7000 and 15000.
"2015 and later" and "2014 and earlier" below are names for the two containers.

The display lists have their own number, `_DL_VERSION_<n>`. It can be lower: 14000 in 11 of
the 13 files stamped 15000.

## Container (SolidWorks 2015 and later)

The file is a ZIP-like archive (port of our `sldcontainer.py`):

- It has an 8-byte header. Bytes 4–7 are `00 00 00 04`.
- Local and central headers carry the usual ZIP fields, but the signatures are
  replaced. Both are found by the marker `14 00 06 00 08 00` (version 20, flags 6,
  method 8).
  - **Local header**, where `sig` is the signature offset and `m = sig + 4`:
    - `m+10` crc32
    - `m+14` compressed size
    - `m+18` size
    - `m+22` name length
    - `m+24` extra length
    - `m+26` name
  - **Central entry**, where `s` = marker − 6:
    - `s+28` name length
    - `s+30` extra length
    - `s+32` comment length
    - `s+42` local header offset (relative to file offset 8)
    - `s+46` name
- Names are **nibble-swapped** per byte (`0x34` ↔ `0x43`).
- Payload is raw DEFLATE (no zlib header), checked by CRC-32.

## Container (SolidWorks 2014 and earlier): OLE2

Pre-2015 files are Microsoft compound files ([MS-CFB], magic
`D0 CF 11 E0 A1 B1 1A E1`). `src/ole.ts` reads them behind the same interface as the
ZIP-like container. The reader was first ported from `readOle` in MeKo's
CAD-Viewer-Projekt (`src/sw.js`).

- It reads the FAT from the 109 header DIFAT slots plus the DIFAT chain, and the
  mini FAT and mini stream (streams under the 4096-byte cutoff, 64-byte mini
  sectors).
- It walks the directory red-black trees recursively. Storage names are joined with
  `/`, so entries get the same names as in 2015+ files
  (`Contents/DisplayLists`, `_MO_VERSION_4700/History`).
- Every sector chain is checked for cycles and out-of-range sectors. Directory walks
  skip entries already visited.
- Streams named `…__ZLB` are compressed and listed without the suffix. Layout: the
  16-byte tag `23 1D D5 71 DA 81 48 A2 A8 58 98 B2 1B 89 EF 99`, then blocks of u32
  uncompressed size, u32 compressed size and a zlib stream. Each block holds 1 MiB
  (1,048,576 bytes) of content, the last one the rest. Two zero sizes end the list; the
  reader also accepts the end of the stream. An empty stream is the tag and the two zeros.
  Only one sample has a stream of several blocks, a `DisplayLists` of 2,264,403 bytes in
  three. The sizes are checked before anything is inflated, and each bounds its inflater,
  like the CRC-checked size of the ZIP path. A stream without the tag falls back to raw
  DEFLATE or zlib, at offset 0 or after 4 bytes, as CAD-Viewer-Projekt does.
- The file version comes from the `_MO_VERSION_<n>` storage.
- OLE2 parts carry `PreviewPNG`, `Contents/DisplayLists__ZLB`,
  `ThirdPtyStore/VisualStates__ZLB` and Office property sets
  (`SummaryInformation`). They do not carry the `docProps/*.xml` entries.

## Entries used

| Entry | Use |
| --- | --- |
| `Contents/DisplayLists` | tessellated display mesh (below) |
| `FaceTessellations/Directory` and `FaceTessellations/<name>` | component placements use `DisplayLists`, mesh groups can be stored in separate streams |
| `PreviewPNG` | PNG thumbnail, the fallback when there is no mesh |
| `ThirdPtyStore/VisualStates` | part color (first `moVisualProperties_c`, then a COLORREF `R G B 00`); textured appearances give no color, see open points |
| `_MO_VERSION_<n>/…` | file version from the entry name |
| `ModelStamps`, `_DL_VERSION_<n>/DLUpdateStamp` | age of the display mesh (see "Model data") |
| `swXmlContents/KeyWords` | features and configurations |
| `swXmlContents/Features` | active configuration of a part |
| `swXmlContents/MATERIALTREE` | density of each material |
| `docProps/custom.xml`, `docProps/ISolidWorksInformation.xml` | `properties`: each named `<property>`, value of its first typed child (`vt:lpstr`, `vt:i4`, …; `FPVals` skipped). Unnamed, empty and `_PID_*` entries are skipped. |
| `docProps/core.xml` | `properties`: root children by local name (`title`, `creator`, `created`, …). On a name clash, custom wins over ISolidWorksInformation, which wins over core. |

A stream may have at most 256 MB. Streams that are small in real files have lower limits:
stamps 64 KB, XML and other model data (`VisualStates`, sheet names) 16 MB, images 64 MB. A
larger one counts as absent. An OLE2 entry gives only its stored size, so there the limit also
applies while inflating.

## Drawings (`.SLDDRW`)

A file is a drawing when it has `Images/Sheet_*`, `SheetPreviews/*` or
`Contents/Sheet*`, or `Contents/VBLists` without `Contents/DisplayLists`. The
layout was first worked out in MeKo's CAD-Viewer-Projekt (`src/sw.js`,
`parseDrawing`).

| Entry | Use |
| --- | --- |
| `Images/Sheet_<n>` | `sheets[n].image`, PNG (640×480 in the sample) |
| `SheetPreviews/SheetNames` | sheet names: u16 count, then one MFC Unicode CString per sheet |
| `Preview` | u32 length (= stream length − 4), then a Windows DIB (BITMAPINFOHEADER, 8 bits per pixel, RLE8). A 14-byte `BM` file header turns it into a BMP. It is used as `preview` (`previewType: "image/bmp"`) only without `PreviewPNG`; the same holds for parts and assemblies. `readSwPreview` (src/preview.ts) tries `PreviewPNG`, then this bitmap, then the first sheet image. In the sample it has 2858×1499 pixels, against 640×480 of `PreviewPNG`. Nothing says which sheet it shows, so only a drawing with one sheet returns it as `previewLarge`, and only when it is the larger image in both directions. |
| `Contents/VBLists` | cached 3D display data. Each referenced part has one block of face tables (same channels as `DisplayLists`) in **part coordinates**. The block is preceded by the model name and the part's full path, both MFC Unicode CStrings. Later mentions of the same path carry no faces. |
| `swXmlContents/xmlstream-<n>` | component tree of the referenced assembly, with the same schema as `COMPINSTANCETREE`. `swTransform` holds 16 numbers that read directly as a column-major matrix (translation in metres). Child placements compose as parent × child. |

The parser emits one mesh per unsuppressed part instance. Instances of a part share
the geometry of its VBLists block, matched by path or else by file name stem. Each
mesh gets the composed `matrix` and a `componentId` from the drawing's `components`
tree. Cached parts that no instance uses keep their own origin, with the path stem
as `componentId`. For `Baugr3.slddrw`, the 15 instances span the world box
(−268.55, −152.19, −410.00)…(570.62, 335.37, 370.62) mm. SolidWorks'
`swBoundingBox` is (−268.73, −152.19, −410)…(570.81, 335.37, 370.81) mm. The
difference comes from tessellated cylinders.

## `Contents/DisplayLists`: face tables

The stream is an MFC-style archive. A class record is `FF FF`, schema u16, name
length u16, then the ASCII class name. The faces live in records of class
`uoTempFaceTessData_c`. After it come later instances that refer back to the class
instead of repeating the name.

Each face holds a run of **channels**. A channel has a 16-byte header of four u32 LE
values, followed by `itemSize × count` bytes of data:

```
itemSize  kind  flags  count
```

| # | itemSize | kind | flags | content |
| - | -------- | ---- | ----- | ------- |
| 1 | 4 | 8 | 2 | `k` strip lengths (u32) |
| 2 | 12 | 100 | 2 | `n` positions, float32 xyz, **metres**; `n = Σ strip lengths` |
| 3 | 12 | 100 | 2 | `n` normals, float32 xyz |
| 4 | 4 | 8 | 2 | further per-vertex data (not used) |
| 5 | 4 | 8 | 2 | one value (not used) |
| 6 | 1 | 8 | 2 | one byte per vertex (not used) |

After the channels follows a trailer with the face bounding box (6 × float64) and ids
(see "Face ids").

**Decoding rule:** scan for channel 1 directly followed by channels 2 and 3, where
`count(2) = count(3) = Σ strip lengths`. That signature has had no false positives
on the samples. Each strip of length `L` gives `L − 2` triangles. Triangle `i` of a
strip is `(i, i+1, i+2)` for even `i` and `(i+1, i, i+2)` for odd `i`. The result is
wound outward: the signed volume is positive.

**Duplicate thread faces.** Under a cosmetic thread, SolidWorks stores the cylinder a second
time. The copy is the only kind of face without an id in the samples (ZIP-like files): 13 in
`Sr220106_13RevB`, 16 each in `Sr220513_01RevB` and `Sr261102_01`. The decoder drops a face
without an id when a face with one has the same bounding box, area and centroid. The two may
differ by 1 % in area, and by 1 % of the box's diagonal in the centroid; the samples stay below
0.003 %. The box alone is not enough: the two triangles of a split square share it. The face
count of these parts then matches SolidWorks'.

## Face ids

A face's trailer repeats its id, an MFC Unicode CString with one line per face that the model
merged into it:

```
moFilletSurfIdRep_c,450,1, \n
moCirPatternSurfIdRep2_c,457,1,0,<moFilletSurfIdRep_c,450,2>, \n
```

The number after the class name is the id of a feature, the same as in `KeyWords`. A merged
face belongs to the feature with the **smallest** of the numbers that start a line; the first
line can name another one. A pattern or mirror wraps the id of the face it copied in `<…>`,
possibly more than once. The innermost id names the feature the copies started from
(`seedFeatureId`).

All 1044 faces of the 28 parts get the feature name SolidWorks reports, in the same order
(`tests/wahrheit_flaechen_testdaten.json` in the decoder repo). Names are read for part
files only. OLE2 files (2014 and earlier) yield no face ids, so their faces have no feature
name and no duplicates are dropped.

## Compatibility audit

The audit covered 92 parts. All 67 modern parts returned a mesh and a PNG
thumbnail. All 25 OLE2 parts (SolidWorks 2011) also return a mesh and a PNG
thumbnail. Their face counts match `build_results_2011.json`. Their mesh volume is
within 0.53% of the measured volume (torus), and within 0.37% for every other part.
`SW_OLE2_FIXTURES` runs this check in `test/ole.test.ts`.

| Parts | 15000 | 17000 | 19000 | 4700 (OLE2) |
| --- | ---: | ---: | ---: | ---: |
| `Solidworks-File-Decoder/testdaten` | 13 | 0 | 15 | 0 |
| [Mechanical Gear Drive](https://github.com/zyadkhalafamen/mechanical-gear-drive-solidworks/tree/main/solidworks-files) | 9 | 0 | 0 | 0 |
| [Mechanical Clamp](https://github.com/hrishiraj12/solidworks-mechanical-clamp) | 0 | 6 | 0 | 0 |
| [Controlled SolidWorks 2011 and 2022 parts](https://github.com/blussyya/sldprt-research-dump/tree/a03a5b3515463d23496536b8a5dc82dce536c1e9/test%20files%20new) | 24 | 0 | 0 | 25 |

The 1,184 archive streams in the 28 reference parts matched the sibling repo's
Python container reader in order, name, uncompressed size, and SHA-256. Signed
mesh volume was within the 1.5% test tolerance in 26 of those parts. The largest
deviation within tolerance was 1.14%. The two known stale meshes,
`Sr220106_10RevB` and `Sr220106_15RevB`, were 99.52% and 7.75% over the reference
volumes. The sibling repo's shape comparison also found differences in four
parts whose volumes pass (`docs/TESTERGEBNISSE.md` in that repo).

All 24 controlled 2022 files matched their measured face counts, and mesh volume
differed by at most 0.531%. The Gear Drive and Clamp parts have no reference
volumes in this audit. The imported part `Schiene` had a mesh. The sibling repo's
105-part project corpus was unavailable, so the audit still lacks a part saved
without a display mesh. [Controlled part measurements](https://github.com/blussyya/sldprt-research-dump/blob/a03a5b3515463d23496536b8a5dc82dce536c1e9/test%20files%20new/build_results.json)

## Assembly display caches

Instances come from the component tree, meshes from the display caches. The
tree reading and the directory-order mapping follow MeKo's CAD-Viewer-Projekt
(`src/sw.js`, `parseAssembly`).

- **Component tree.** `swXmlContents/COMPINSTANCETREE` is UTF-8 XML. `swFile`
  rows give id, `swDocType` and `swPath`; `swModel` rows point to a file
  (`swFileRef`); an assembly model lists its components as `swReference`
  children (`swComponentName`, `swReferenceNumber`, `swModelRef`,
  `swConfigurationName`, `swSuppressed`, `swHidden`, `swTransform`). The root is
  the model of the first `swFile`. A component's id is its instance path, e.g.
  `Sub-1/Part-2`. Hidden propagates to children. Suppressed instances are not
  rendered, and suppressed sub-assemblies are not expanded. The root model's
  `swBoundingBox` (min xyz, max xyz, metres) is SolidWorks' exact box.
- **Transforms.** `swTransform` has 16 numbers in the row-vector convention:
  rows 0–2 rotation, row 3 translation in metres, last value the scale. Read in
  order, they form the column-major matrix of `SwMesh.matrix`, after converting
  the translation to mm and applying the scale to the rotation. Nested
  transforms compose as `parent · child`.
- **Inline caches.** Triangles in `Contents/DisplayLists` use part-local
  coordinates. `uoTempAssemblySHDData_c` records carry the instance chain
  (`Sub-1@Top/Part-2@Sub`) and the saved, already composed transform. Without a
  tree, these records are the instances.
- **Separate caches.** `FaceTessellations/Directory` holds `u32 2, u32 ?, u32
  rows`. Each row is `u32 id`, the instance chain (MFC CString), `u32`, 8 bytes,
  the 8-byte signature of the row it reuses (zero for none), its own 8-byte
  signature, the stream name (`000-000-001`), `u32 ordinal` and a `u32` count
  of 12-byte items. A row with a stream points to a face group in that stream:
  a 56-byte header with ordinal, signature and face count. Repeated instances
  have no stream, ordinal `0xFFFFFFFF` and reuse the geometry of the row with
  the referenced signature. Pattern rows have neither stream nor reference.
- **Mapping.** Cache instance chains map to tree ids by dropping the
  `@Assembly` suffixes. This also handles a file saved as a copy, whose cache
  keeps the old assembly name (Baugr2: `…@Baugr1`). An instance without its
  own cache reuses the mesh of another instance of the same part and
  configuration, so instances share their buffers.
- **Fallback.** When rows cannot be paired with groups, faces are assigned to
  bodies by body headers in the streams (`u32 1, 1, 0, 0`, then `96 ?? 20 00`;
  body index 20 bytes before). Bodies are assigned to parts in the order in
  which `Name-N@Assembly` names followed by a stream name appear in the
  directory text. A second pass matches `Name-N@` alone, for copies. Without a
  directory, the order is the order in which parts first appear in the tree. A
  stream without body headers is not guessed at.
- **Validation.** Baugr1 (5 parts), Baugr2 (2 parts, saved as a copy) and
  Baugr3 (4 sub-assemblies, 15 parts, rotations of 30°, 90° and 180°) match
  their `swBoundingBox`. Baugr1 and Baugr2 match within 0.05 mm. Baugr3 is up
  to 0.36 mm smaller because the tessellation cuts the Ø50 cylinders short. The
  directory-order fallback gives the same meshes. Gear Drive (24 and 23
  instances) and Mechanical Clamp (7) render as before. The test data has no
  hidden or suppressed components, so tests cover them with edited trees.

## Face colors

Part meshes include a `color` on a face range when the face has an appearance of its own
that is a plain color. The appearance lies between two copies of the face's id:

- u32 1, u32 `0xFFFFFFFF`, u16 class tag
- COLORREF (`R G B 00`), 8 bytes
- two CStrings, texture and material
- six doubles, all 0…1 in the samples
- a u32 flag, 1 for a texture

The 20 bytes before the second copy are u32 1, `0xFFFFFFFF`, scope, node id and 0. Scope 0
is the face's own appearance, scope 2 an inherited one.

The samples show the flag, but not a face with a plain color:

| Appearance | Flag 1 | Flag 0 |
| --- | ---: | ---: |
| a face's own (scope 0): 104 named `Thread`, 1 without a name | 105 | 0 |
| inherited (scope 2), without a name | 0 | 5 |
| first in `VisualStates`: named `texture` | 6 | 0 |
| first in `VisualStates`: without a name | 0 | 27 |

That a face's own appearance with flag 0 is drawn in its COLORREF is assumed from the body
records. Only synthetic tests cover it. An empty name does not rule out a texture: one of
the 105 has none. Two appearances on one face, or an unknown layout, give no color.

## Model data

**Features and configurations** come from `swXmlContents/KeyWords`, an XML document. One
junk byte (`0x86`) precedes it in all 33 sample parts.

```xml
<Keywords Name="…">
  <Configuration id="0" Name="Standard" Description="…" Material="…"/>
  <Extrusion id="1045" Name="…" DissectableChildren="1033"><Dimension Name="D1">3</Dimension></Extrusion>
  <Feature id="37" Name="…" Type="…"/>
</Keywords>
```

- Elements are sorted by id as text. Sorted by number, they follow the feature tree.
- `Name` and `Type` are in the author's language. The kind comes from the element:
  `Extrusion` (also cuts by extrusion), `Cut`, `HoleWizard`, `Sketch`, else `Feature`.
- `DissectableChildren` lists the ids of contained features. The dimensions of a hole sit in
  its sketches.
- A `<Dimension>` holds display text, e.g. `<MOD-DIAM>3.3` for Ø3.3.
- Nothing marks folders, lights and default planes as such. `listFeatures` tells them by
  what they lack: a face, a dimension, a number in the name.
- The active configuration is the `swConfiguration` with
  `swMostRecentConfiguration="YES"` in `swXmlContents/Features` (parts) or
  `COMPINSTANCETREE` (assemblies).
- Features are read for parts only.
- The samples nest two levels deep (hole, sketch). The decoder leaves out links that
  would close a cycle or nest more than 64 features.

**Material.** `KeyWords` names the material of each configuration.
`swXmlContents/MATERIALTREE`, in 7 of the 28 `testdaten` parts, adds the density: each
`<material name="database|name">` has a `<DENS value="…">` in kg/m³. Its
`<configurationslist>` also maps configurations to materials (`database|name|id`).

**Mass properties.** The property `SW-MassProp-Config-<n>`
(`docProps/ISolidWorksInformation.xml`, `n` = configuration id) holds 14 comma-separated
numbers in SI units: center of mass x, y, z (m), volume (m³), area (m²), mass (kg), six
moments of inertia and two more values. 4 of the 28 `testdaten` parts have it, one of them
rounded to `0.00`. Values can also be older than the model, so they count only if

- all 14 are finite, and volume and area are positive,
- they belong to the active configuration and the mesh is not stale,
- they fit the mesh, whose facets cut curved faces a little short:

| Value | Tolerance | Worst accepted sample |
| --- | ---: | ---: |
| volume | 1.25 % | 0.98 % |
| area | 1.5 % | 0.42 % |
| center of mass, of the bounding box's diagonal | 0.25 % | 0.085 % |

A density of 1000 kg/m³ is SolidWorks' default and means no material, so the mass is dropped.
3 of the 4 pass, with a mass; their volumes match the reference within
0.01 %. The 5 parts and 3 assemblies of CAD-Viewer-Projekt pass without a mass.

**Stale meshes.** SolidWorks counts changes to the model. `ModelStamps` holds the count as u32
at offset 4; `_DL_VERSION_<n>/DLUpdateStamp` holds, at offset 0, the count at which the
display mesh was made. They differ in exactly two samples, `Sr220106_10RevB` (113 and 105) and
`Sr220106_15RevB` (191 and 183), the two whose volume is off (see "Compatibility audit").

## Geometry analysis

`parseSwFile` analyses the display mesh after decoding (`src/geometry/`). The
algorithms come from the colleague's CAD-Viewer-Projekt (`src/geom.js` and the
section snapping in `src/app.js`) and were ported to TypeScript on flat typed
arrays.

- **Faces.** `SwMesh.faces` has one `SwFaceInfo` per face range. A face is a plane when
  all vertex normals lie within 1e-5 of their mean. It is a cylinder when the normals
  are perpendicular to an axis, which is the smallest eigenvector of the normals'
  scatter matrix, and the points fit a circle (Kasa fit). It is a cone when the
  normals' component along that axis is constant, and a sphere when the points fit a
  sphere. Anything else is `other` (freeform). The tolerance is max(2e-4 mm, face
  size × 2e-5). Radii come from the fit, not the facets: the Ø20 bore in
  `wuerfel_L20` measures 10.000, while its facets reach only 9.8. A cylinder is
  `full` when its points fill all twelve 30° sectors.
- **Edges.** `SwMesh.edges` holds line segments, and `edgeRanges` holds one polyline
  per edge with its type (line, circle or arc, curve) and the two faces it borders.
  Edges are the triangle sides that a face uses only once. Vertices are welded on a
  1e-4 mm grid. The segments are grouped by face pair, chained, and split where the
  direction turns by more than 50°.
- **Stats.** `SwParseResult.stats` holds the world-space bounding box, volume, its
  center and area over every mesh, hidden instances included. The volume uses the divergence
  theorem, with each triangle oriented along its vertex normals. The box adds the
  analytic extent of full outer cylinders, so `zylinder` (Ø50×80) measures
  50 × 80 × 50 instead of the facets' 49.64.
- **Budget.** Assembly instances share `positions`, so each distinct mesh is analysed
  once. Above 1.5 M distinct vertices, `parseSwFile` skips the face and edge analysis
  with the issue `analysis-skipped` (severity `info`) but still computes the stats. A synthetic mesh with 1.5 M vertices
  and 7500 faces takes about 1.1 s. The sample parts take under 10 ms each.
- **Measuring** runs on the main thread on picked elements (`SwPick`: a face or edge
  of a mesh, or a world point). It honours the instance `matrix`, which must be rigid
  or uniformly scaled, and returns plain world-space data: `describe`, `measurePair`
  (values with optional `from`/`to` dimension lines), `angleBetween` / `angle3` (with
  arc geometry), `closestPoint`, `snapPoints`, and `sectionContour`. `sectionContour`
  chains the plane cut per face and moves the points onto the fitted cylinder or
  sphere, so the `wuerfel_L20` bore's contour measures Ø20.000.

## Open points

- **Colors.**
  - After the COLORREF come 8 bytes and then the texture name as an MFC Unicode CString
    (`FF FE FF`, length, UTF-16).
  - A textured appearance (non-empty name, e.g. `texture`) stores white or a nominal base
    color that SolidWorks does not display, so it is not used. The first record in
    `VisualStates` is textured in 6 of 28 samples. In 4 of them the first one in
    `DisplayLists` is too, and the viewer uses its default grey.
  - Feature colors, textures and a face with a plain color of its own (see "Face colors")
    remain open.
- **Parts without a mesh** fall back to the thumbnail when present. This path
  still needs verification with a real part fixture.
- **OLE2 properties.** Legacy files store properties as OLE property sets
  (`SummaryInformation`, `DocumentSummaryInformation`), which are not read yet.
- **OLE2 drawings and assemblies** are untested. No sample file was available.
- **Drawing configurations.** VBLists blocks are keyed by part path only. A drawing
  that shows two configurations of one part uses the first block for both.
