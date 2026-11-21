/** Probe scenes written into res://_mcp_probe/ of the lab before each test. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PROBE_DIR } from './harness.js';

/** Open/Target get a fresh name per test: the editor keeps an opened scene in memory. */
let seq = 0;
export const P = { open: '', target: '' };
export const ENTITY = 'res://_mcp_probe/Entity.tscn';
export const ENTITY_SCRIPT = 'res://_mcp_probe/entity.gd';
export const TILES = 'res://_mcp_probe/Tiles.tscn';
export const TOOLED = 'res://_mcp_probe/Tooled.tscn';
export const DATA = 'res://_mcp_probe/Data.tres';
export const HOST = 'res://_mcp_probe/Host.tscn';

export const FILES: Record<string, string> = {
  'Open.tscn': `[gd_scene format=3]

[node name="Open" type="Node2D"]

[node name="Keep" type="Node2D" parent="."]
position = Vector2(5, 6)
`,
  'Target.tscn': `[gd_scene format=3]

[node name="Target" type="Node2D"]

[node name="A" type="Node2D" parent="."]
position = Vector2(1, 2)

[node name="Gone" type="Node2D" parent="."]
`,
  'entity.gd': `extends Area2D

@export var speed: float = 5.0
`,
  'Entity.tscn': `[gd_scene load_steps=2 format=3]

[ext_resource type="Script" path="res://_mcp_probe/entity.gd" id="1_ent"]

[node name="Entity" type="Area2D"]
collision_layer = 4
collision_mask = 2
script = ExtResource("1_ent")
speed = 7.0

[node name="Body" type="Sprite2D" parent="."]
`,
  // a @tool script that changes an external resource in the editor's memory on open
  'data.gd': `extends Resource

@export var value: int = 1
`,
  'Data.tres': `[gd_resource type="Resource" script_class="Resource" load_steps=2 format=3]

[ext_resource type="Script" path="res://_mcp_probe/data.gd" id="1_d"]

[resource]
script = ExtResource("1_d")
value = 1
`,
  'tooled.gd': `@tool
extends Node2D

@export var data: Resource

func _ready() -> void:
\tif Engine.is_editor_hint() and data:
\t\tdata.value = 42
`,
  'Tooled.tscn': `[gd_scene load_steps=3 format=3]

[ext_resource type="Script" path="res://_mcp_probe/tooled.gd" id="1_t"]
[ext_resource type="Resource" path="res://_mcp_probe/Data.tres" id="2_d"]

[node name="Tooled" type="Node2D"]
script = ExtResource("1_t")
data = ExtResource("2_d")
`,
  'Host.tscn': `[gd_scene load_steps=2 format=3]

[ext_resource type="PackedScene" path="res://_mcp_probe/Entity.tscn" id="1_e"]

[node name="Host" type="Node2D"]

[node name="A" type="Node2D" parent="."]

[node name="Placed" parent="." instance=ExtResource("1_e")]
position = Vector2(10, 20)
`,
  'Tiles.tscn': `[gd_scene load_steps=2 format=3]

[ext_resource type="TileSet" path="res://resources/tilesets/ground_tileset.tres" id="1_ts"]

[node name="Tiles" type="Node2D"]

[node name="Ground" type="TileMapLayer" parent="."]
tile_set = ExtResource("1_ts")
`,
};

export function writeFixtures(): void {
  mkdirSync(PROBE_DIR, { recursive: true });
  seq++;
  for (const [name, text] of Object.entries(FILES)) {
    const out = name === 'Open.tscn' || name === 'Target.tscn' ? name.replace('.tscn', `_${seq}.tscn`) : name;
    writeFileSync(join(PROBE_DIR, out), text);
  }
  P.open = `res://_mcp_probe/Open_${seq}.tscn`;
  P.target = `res://_mcp_probe/Target_${seq}.tscn`;
}
