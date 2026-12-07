# StoryStudio

**A free, browser-based, AI-assisted storytelling video editor.**

StoryStudio is being built for creators who already have a script, narration recording, and a large collection of generated still images (often 70–90 Flow AI images for a 5–7 minute video). The goal is to automate repetitive editing: understand the narration, inspect and match existing images, assemble a paced timeline, add motion and sound design, and let the creator direct revisions using natural language.

This README is the project handoff document. An AI coding assistant or new developer should read it before changing the code.

## Product vision

StoryStudio is **not a basic slideshow maker**. It should make still images feel alive and automate repetitive editing. The creator acts as director/reviewer, not as someone who must manually arrange dozens of images. AI proposes and performs edits, while important changes remain reviewable.

### Intended workflow
1. Create/open a project.
2. Import narration audio, script, and existing image assets.
3. Analyse the script into chronological visual beats.
4. Visually inspect imported images and match them to narration beats.
5. Assemble the timeline using all suitable images. Several images may belong to one beat; some beats may have no image.
6. Suggest clip durations, camera movement, transitions, and pacing.
7. Analyse narration timing and suggest scene-boundary improvements.
8. Suggest contextual sound effects and music; allow the creator to import and place audio.
9. Allow natural-language editing through the AI assistant.
10. Preview and export the finished video.

**Critical image-count rule:** never force the number of images to equal the number of narration beats. For example, 80 images and 50 beats is valid. A beat can use multiple images or no image. Preserve the creator's existing assets and intended story order.

## Current implementation

### Editor and project basics
- React + TypeScript + Vite single-page editor.
- Dark, glass-inspired interface with workspace, scene navigation, preview, timeline, and inspector.
- Scene creation, selection, removal, title and direction editing, and duration adjustment.
- Entrance transition choices: hard cut, fade, and dissolve-style preview.
- Still-image camera movement presets: zoom in, zoom out, pan left, pan right, and cinematic drift/float.
- Movement-strength control.
- Audio playback acts as the master playback clock; selected scene follows cumulative scene durations.
- Timeline/audio seeking updates the selected scene.
- Responsive layout is intended for desktop and mobile.

### Media library and persistence
- Import images, audio, and video through the browser file picker.
- Media assets are stored in browser IndexedDB (database story-studio-media; image and audio object stores).
- Project state (scenes, active scene, project name, script, and generated scene plan) is saved in browser localStorage.
- Persistence is browser-local, not cloud project sync. Use the same browser/device to access locally stored media.
- Media can be assigned to the selected scene.

### AI assistant and proposed edits
- Gemini-powered assistant receives project name and current scene data.
- Supported proposed edits: change scene duration, rename a scene, or update its direction/note.
- Proposed edits are shown for review before application.
- API validates scene IDs and edit types; suggestions alone should not silently change the timeline.
- Temporary Gemini server errors have retry handling in the main assistant, script-analysis, and image-matching endpoints. Image matching retries transient network/429/5xx failures up to three attempts.

### Script-to-scenes analysis
- Creator can paste the narration script and import corresponding audio.
- Gemini converts the script into chronological visual beats with titles, visual notes, script excerpts, and duration weights.
- Server scales suggested weights to narration's total duration.
- Result is a reviewable scene plan; creator can apply it or expand it into camera shots.
- This is beat-level timing, **not word-level speech transcription or forced alignment**.

### Shot expansion
- Each visual beat can be expanded into two or three consecutive camera shots of the same moment.
- AI suggests framing, camera movement, and whether to reuse the current visual or recommend a new image.
- Expanded shot durations are allocated within the parent beat's original duration.
- Expansion does not create new image files; it produces shot directions and timeline entries.

### Existing Flow image matching
- Gemini inspects imported still images and matches each image to a narration beat.
- Images are converted to smaller JPEG thumbnails in the browser before upload.
- Matching requests are sent in batches of up to 8 images, with the narration beat list supplied to each batch. Each batch retries Gemini temporary HTTP errors (500, 502, 503, 504) up to three times, using 700 ms, 1400 ms, and 2800 ms delays.
- Each batch's thumbnails are prepared and matched independently, so a thumbnail-preparation or Gemini failure does not discard completed batches. Completed batches are saved into the review list immediately.
- Matching continues after a failed batch, reports its original batch number, and offers a retry action that resubmits only failed batches; successful batches are not repeated. Retry progress keeps the original batch numbering (for example, retrying batch 3 of 10).
- Progress is displayed as the current batch number and total original batches.
- Each image is assigned one best-matching beat; multiple images may be assigned to the same beat and beats may remain unmatched.
- Results are reviewable. Creator can change each image's beat assignment before building the timeline.
- Timeline assembly creates one clip per matched image, shares each beat's duration across its assigned images, and retains unmatched narration beats as no-image scenes.
- Assembly includes basic pacing weights and camera movement suggestions.
- **Known limitation:** batches are matched independently. There is not yet a strict global chronological-order optimiser across all batches. Review assignments before assembly, especially for large image sets.

### Narration pause detection
- Browser Web Audio analysis measures signal energy in short windows.
- Quiet stretches of at least about 0.36 seconds are shown as clickable review markers.
- Selecting a marker seeks narration playback to that point.
- Detector is heuristic: not speech recognition, may miss quiet speech, and may flag intentional pauses.
- Markers are not automatically cut from narration.

### Character prompt builder
- The Character tab accepts a short character description and an optional style line.
- The serverless `api/character-prompt.ts` route asks Gemini to recommend one of five allowed flat background colors and return a ready-to-paste character image prompt.
- The prompt is for one centered, full-body character in a neutral pose, with generous edge clearance, no drawn eyes, a uniform flat background, dark reddish-brown outlines, hand-painted shading, no props or text, and 16:9 framing.
- The server validates the background color against its allowlist, checks the prompt length and selected color, and returns a reason plus up to 12 short avoid-color labels. API keys remain server-side and are redacted from errors.
- The prompt can be copied. This is optional prompt assistance only: it does not generate artwork, remove backgrounds, or modify project media.
- The creator removes the background externally and imports the finished transparent PNG through Character Layers. Gemini's color suggestions are not guaranteed to be correct, so inspect the recommended background before generating artwork.

### Character layers — Stage 1
- Transparent PNGs are imported through the dedicated Character Layers workspace and stored as original PNG files in the existing IndexedDB `images` object store, tagged with `kind: "character"`.
- The importer does not draw the image to a canvas, flatten transparency, or convert it to JPEG. The original PNG blob is retained.
- A scene can keep its existing background image and add one or more character layers above it.
- Each character layer has normalized X/Y position, scale, rotation, and horizontal flip. New character layers start at **150% scale** (a larger starting size); adjust the Scale (%) field or drag the layer to reposition it. Existing saved layers keep their previously saved scale.
- Character layer data is stored as an optional `characterLayers` array on each scene. Older saved projects without this field continue to load; existing scene background images and clips remain unchanged.
- Character assets are kept separate from ordinary background images during AI image-to-beat matching.
- **Status:** deployed to production. A real transparent PNG and mobile interaction test are still required before calling the workflow end-to-end validated.

### Character transform keyframes — Stage 3
- Character layers use the existing schema `keyframes` array; each record stores `id`, scene-local `time`, `x`, `y`, `scale`, `rotation`, and `easing`. No second animation format is introduced.
- Add a keyframe at the current narration playhead time to capture the character's current transform. Easing options: linear, ease-in, ease-out and ease-in-out.
- The Motion timeline row displays keyframe markers for every character layer across the full project timeline, positioned within their owning scene. It horizontally follows the narration playhead automatically alongside the Visuals track, so the current scene and its motion markers stay in view during playback; manual horizontal scrolling is not required to follow the voiceover. Tapping any marker selects its scene and character layer and moves the narration playhead to that keyframe; markers remain visible when switching scenes and after project reload. Markers can be removed from the Character Layers inspector. Edits are included in the existing project undo/redo history.
- The Character Layers inspector has a collapsible motion-keyframe list, compact scrollable records, editable keyframe times and easing, multi-select with Select all / Clear selection / Delete selected, and a confirmed Clear all action. These controls edit the existing transform `keyframes` array; no schema migration or second animation format is introduced.
- Bulk Delete selected and confirmed Clear all update the same scene JSON captured by the editor's existing undo/redo history, so the removed keyframe records (including exact times and easing) are restored by Undo and removed again by Redo. Clear all also clears the selected record, bulk selection, active drag and highlighted timeline marker.
- Dragging a character pauses narration playback and locks the playhead time for the entire pointer drag. Transform changes update one keyframe at that fixed time; a keyframe within 0.1 seconds is reused instead of creating another record for each pointer movement.
- A queued audio `timeupdate` that arrives after playback is paused is ignored, and audio-driven scene synchronization is suppressed during character dragging. This prevents a stale narration timestamp from switching away from the scene being edited when the creator first touches a character.
- Scene selection is not re-synchronized from paused narration whenever scene data changes. Audio playback and explicit seeking remain the sources for narration-driven scene synchronization, avoiding a jump back to the first scene after a character drag ends.
- The **Simplify keyframes** action merges records less than 0.1 seconds apart and removes consecutive records whose position, scale and rotation differ by no more than 0.5 units. The change uses the normal project history, so Undo restores the original keyframe records and times.
- Editing a keyframe time clamps it to the selected scene duration, ignores non-finite input, rounds to milliseconds, and re-sorts the keyframe array so interpolation uses chronological order. Equal-time records have deterministic ID ordering.
- Bulk selection is reset whenever the active scene or selected character layer changes, preventing a stale selection from being applied to another layer. Collapse/Expand only hides or reveals the list and does not clear the selected keyframe.
- Keyframe controls use mobile touch targets of at least 40 px and a narrow-screen layout intended to fit 360 px viewports without horizontal scrolling. Actual-device overflow and tap testing is still required.
- Preview interpolation uses narration audio as the master clock and updates the character wrapper, so eye overlays inherit the same movement. Before the first transform keyframe the character holds its base transform; after the last it holds the final keyframe.
- Old projects without transform keyframes remain compatible; their character layers retain their existing static transforms.
- **Status:** implemented in the editor; verify playback, scrubbing, mobile marker dragging and undo/redo with a real project before considering it fully validated.

### First-stage 2D character rig workspace
- A Rig inspector tab has been added.
- Creator can select an imported character image.
- A visual skeleton guide overlays the selected artwork.
- Current guide controls: head turn, left arm, right arm, left leg, right leg, plus reset pose.
- Guide displays joint/limb angle changes for rough pose planning.
- **Important limitation:** this is a visual rigging guide only. It does not yet separate artwork into body-part layers, deform a mesh, skin vertices to bones, or animate a real character puppet. Do not describe it as a complete skeletal animation engine.

## AI-editable rig schema

Character rig data is plain JSON inside the saved project state. The canonical version is identified by the top-level `characterRigSchemaVersion: 1`. Scene character data lives in each scene's optional `characterLayers` array. This same schema is intended for manual controls and future AI-proposed edits; there is no separate AI-only rig representation.

Each character layer uses these fields:

- `id`, `assetId`: stable layer identity and reference to the imported transparent character PNG asset.
- `x`, `y`: layer centre in scene-preview percentages (0–100).
- `scale`: percentage of the base display size (100 is the original default display size). New character layers initialize at 150%; existing project values are preserved.
- `rotation`: degrees; `flipX`: horizontal mirror flag.
- `eyeLayers`: array of independently placed eye records, each with `id`, local `x`/`y` percentages, `width`/`height` percentages, `rotation` degrees and `style` (`round`, `oval` or `dot`). Coordinates are relative to the character so eyes follow its transform.
- `eyeSpacing`: default spacing hint for eye placement, in local character percentage units.
- `blink`: `enabled`, `intervalMinSeconds`, `intervalMaxSeconds` and `durationSeconds`.
- `lookKeyframes`: time-ordered records `{ id, time, direction }`, where direction is `left`, `right`, `up`, `down` or `center`.
- `keyframes`: time-ordered transform records `{ id, time, x, y, scale, rotation, easing }`; easing is `linear`, `ease-in`, `ease-out` or `ease-in-out`. Times are seconds from the start of the scene.

Example (illustrative JSON; arrays may be empty until those features are implemented):

```json
{
  "characterRigSchemaVersion": 1,
  "scenes": [{
    "id": 1,
    "characterLayers": [{
      "id": "rat-layer-1",
      "assetId": "character-rat-png",
      "x": 50,
      "y": 52,
      "scale": 100,
      "rotation": 0,
      "flipX": false,
      "eyeLayers": [
        { "id": "left-eye", "x": 43, "y": 28, "width": 9, "height": 12, "rotation": 0, "style": "round" },
        { "id": "right-eye", "x": 57, "y": 28, "width": 9, "height": 12, "rotation": 0, "style": "round" }
      ],
      "eyeSpacing": 14,
      "blink": { "enabled": true, "intervalMinSeconds": 2.5, "intervalMaxSeconds": 5, "durationSeconds": 0.12 },
      "lookKeyframes": [
        { "id": "look-1", "time": 13, "direction": "right" }
      ],
      "keyframes": [
        { "id": "move-1", "time": 12, "x": 15, "y": 52, "scale": 100, "rotation": 0, "easing": "ease-in-out" },
        { "id": "move-2", "time": 14.5, "x": 85, "y": 52, "scale": 100, "rotation": 0, "easing": "ease-in-out" }
      ]
    }]
  }]
}
```

Compatibility: existing projects without `characterRigSchemaVersion` or without optional eye/blink/look/keyframe fields remain valid. New projects save schema version 1 and initialize empty future-feature arrays/settings on new character layers. Missing optional fields in older layer records are treated as empty/default data; do not discard unknown fields when applying edits.

Future Gemini integration is **not implemented in this stage**. When added, Gemini must read this JSON and return a proposed patch/change set against it. StoryStudio must display the proposed changes for user review and only update project JSON after explicit approval. Manual dragging and numeric controls are simply alternate editors of the same data.

## Character animation roadmap

Build exactly these three stages, one at a time. Complete and deploy each stage before beginning the next. The target is a flat faceless 2D character cutout (for example, a rat) placed over a scene background, with independent 2D eyes and simple narration-driven character movement. The creator supplies transparent PNGs; StoryStudio does not remove backgrounds.

1. **Stage 1 — Character layers (current):** import ready transparent PNGs as `character` assets without flattening or JPEG re-encoding; store original PNG blobs in IndexedDB; let a scene hold a background plus one or more character layers; edit X/Y position, scale, rotation and horizontal flip by preview dragging and numeric fields; support mobile and preserve old projects.
2. **Stage 2 — Flexible eye layers:** add 1–8 eye layers per character layer; drag into place and set size, rotation and spacing; choose round white eye with dark pupil, oval, or dot; support automatic random blinks and left/right/up/down/center look direction that can change over time; eyes follow the parent character's transforms.
3. **Stage 3 — Character keyframes (implemented):** keyframe character-layer position, scale and rotation over scene duration; support linear, ease-in, ease-out and ease-in-out; display draggable/selectable keyframe markers on the selected scene timeline; preview animation in sync with narration audio, which remains the master clock.

No bones, skinning, mesh deformation, skeletal puppet system, or background-removal/cutout tool is part of this roadmap. AI-suggested changes must remain reviewable and must never be silently applied.

## Known limitations / not yet implemented
- No finished MP4/video export pipeline yet.
- No complete cloud project storage or cross-device media sync.
- No true word-level transcription or audio-to-script forced alignment.
- Script scene timings are weighted estimates scaled to audio duration.
- Pause detection is signal-energy heuristic only.
- Camera movement is currently a basic preview treatment, not a complete render/export animation pipeline.
- **Stage 1 character layers:** implementation must still be tested with real transparent PNGs and on mobile; PNG import is designed to preserve the original blob and alpha channel.
- **Stage 2 eye layers:** implemented in the editor and persisted through the existing `eyeLayers`, `eyeSpacing`, `blink` and `lookKeyframes` schema fields. Preview/mobile interaction still requires user testing. Automatic blinking runs while preview playback is active; timed look changes follow the narration clock when audio is loaded.
- **Stage 3 character keyframes:** implemented in the existing rig schema and timeline, including undoable bulk keyframe management, clamped/sorted time edits, layer-scoped selection and 360 px touch-layout improvements; real-world mobile, undo/redo and narration-sync testing remains outstanding.
- There is no background-removal/cutout feature. Creators remove backgrounds externally and import ready transparent PNGs.
- No automatic contextual SFX/music placement system yet.
- Image matching does not yet globally optimise chronological ordering across separate batches.
- Gemini image interpretation and scene plans can be wrong; keep review and correction tools.
- Image matching preserves successful batches after failures. Thumbnails are prepared only for the batch currently being processed; retrying a failed batch regenerates thumbnails only for that failed batch, and only those images are sent back to Gemini.

## Technical architecture
- **Frontend:** React 18, TypeScript, Vite.
- **UI icons:** lucide-react.
- **Backend:** Vercel serverless API routes under api/.
- **AI provider:** Google Gemini API, called server-side.
- **Default model:** gemini-3.5-flash-lite (overridable using GEMINI_MODEL).
- **Secrets:** GEMINI_API_KEY is read from server environment variables. Never put API keys in frontend code, README, commits, chat messages, or client-visible config.
- **Local media:** IndexedDB.
- **Local project metadata:** localStorage.

### Main project files
| File | Responsibility |
|---|---|
| src/App.tsx | Editor state and composition; coordinates workspace panels, project state, media, script, image matching and playback |
| src/types.ts | Shared TypeScript types for scenes, character layers, keyframes, sync data, history, saved projects and character prompts |
| src/constants.ts | Initial scene data and project local-storage key |
| src/storage.ts | Loading saved project data and opening the browser media database |
| src/utils/animation.ts | Character transform interpolation at a given scene time |
| src/utils/audio.ts | Narration audio pause detection |
| src/utils/pacing.ts | Scene pacing calculations |
| src/utils/time.ts | Time formatting helper |
| src/components/AssistantPanel.tsx | AI assistant panel for prompts, proposed edits and applying or discarding changes |
| src/components/CharacterPromptBuilder.tsx | Character description/style form and generated prompt/background recommendation |
| src/CharacterCutout.tsx | Browser-native flood-fill cutout, sampling, manual edge repair, and transparent PNG save |
| src/cutout.css | Responsive styling for the cutout workspace |
| src/styles.css | Editor and workspace styling |
| src/main.tsx | React application entry point |
| api/ai.ts | Gemini natural-language assistant and validated scene-edit proposals |
| api/sync.ts | Script-to-visual-beats analysis and duration allocation |
| api/expand.ts | Expands visual beats into camera-shot suggestions |
| api/match-assets.ts | Gemini visual matching of imported image thumbnails to narration beats |
| api/character-prompt.ts | Validated Gemini character prompt and cutout-background suggestions |

## Development setup
Requirements: a recent Node.js version and npm.
```bash
npm install
npm run dev
```
Production build check:
```bash
npm run build
```
Vercel environment variables:
- GEMINI_API_KEY — required for Gemini-powered features.
- GEMINI_MODEL — optional; defaults to gemini-3.5-flash-lite.

Do not commit real environment-variable values.

## AI coding assistant handoff instructions
If you are another AI assistant continuing this repository:
1. Read this README completely before making changes.
2. Inspect current source files and Git history; this document may lag behind the latest code.
3. Treat the product vision and image-count rule above as core requirements.
4. Preserve existing user projects and local media. Avoid destructive state migrations.
5. Keep AI edits reviewable; never silently apply speculative timeline changes.
6. Prefer free/browser-native capabilities where practical. The project is intended to remain low-cost.
7. Keep the interface polished, dark/glass-inspired, animated where useful, and usable on Android/mobile screens.
8. Do not claim a feature is complete unless it works end-to-end. Update this README whenever functionality or limitations change.
9. After code changes, run npm run build where possible, inspect Vercel deployment status, and report whether it is actually READY.
10. Never request or expose the user's API keys. Use existing Vercel environment configuration.

### Recommended next development priorities
1. Test Stage 1 cutout with real Flow character images, including one with enclosed areas similar to the sampled background.
2. Test Stage 1 with transparent PNGs on Android/mobile and desktop, including multiple character layers and old saved projects.
3. Test Stage 2 eyes on real transparent character PNGs, including dragging, pair spacing, styles, blinking, timed looks, transforms, save/reload and Android/mobile.
4. Test Stage 3 character-layer keyframes synced to narration, including interpolation, marker drag/delete, easing, mobile and undo/redo.
5. Improve image matching with global sequence/order awareness across batches.
6. Build a reviewable scene-boundary suggestion workflow using narration pause markers.
7. Build contextual SFX suggestions and manual audio placement.
8. Develop a reliable video rendering/export pipeline.

## Repository
https://github.com/juniorprincemhelem/StoryStudio

## Undo and Redo behavior

Undo and Redo record project edits rather than navigation or selection. Continuous edits such as dragging, resizing, sliders, and text entry are grouped into one history step after a short 500 ms pause. Discrete project changes are captured as one step. The history keeps up to 100 snapshots and stores media references and settings rather than duplicating audio or image bytes. A new edit after Undo clears Redo. Undo and Redo restore scene and character selections safely and keep the narration playhead aligned with the restored scene timing.
