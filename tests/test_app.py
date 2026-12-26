from io import BytesIO
import tempfile
import unittest
from pathlib import Path

from app import create_app


class OrbitalAppTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        root = Path(self.temp.name)
        self.app = create_app({
            "TESTING": True,
            "WTF_CSRF_ENABLED": False,
            "DATABASE": str(root / "instance" / "test.db"),
            "VAULTS_DIR": str(root / "vaults"),
            "INSTANCE_PATH": str(root / "instance"),
            "SECRET_KEY": "test-key",
        })
        self.client = self.app.test_client()
        self.vault = Path(self.app.config["VAULTS_DIR"]) / "Orbital-Vault"

    def tearDown(self):
        self.temp.cleanup()

    def test_default_vault_starts_without_precreated_folders_or_notes(self):
        self.assertEqual({path.name for path in self.vault.iterdir()}, {".orbital"})

    def test_create_save_search_and_rebuild_note_index(self):
        response = self.client.put("/api/notes", json={
            "path": "01-Networking/SNMP.md",
            "content": "# SNMP\n\nCommunity-based monitoring.",
        })
        self.assertEqual(response.status_code, 200)
        self.assertEqual((self.vault / "01-Networking" / "SNMP.md").read_text(), "# SNMP\n\nCommunity-based monitoring.")
        self.assertEqual(self.client.get("/api/search?q=Community").json["results"][0]["title"], "SNMP")
        self.assertEqual(self.client.post("/api/index/rebuild").json["indexed"], 1)

    def test_create_vault_starts_empty_and_activates_it(self):
        response = self.client.post("/api/vaults", json={"name": "Training"})
        self.assertEqual(response.status_code, 201)
        training = Path(self.app.config["VAULTS_DIR"]) / "Training"
        self.assertEqual([path.name for path in training.iterdir()], [".orbital"])
        self.assertTrue((training / ".orbital" / "vault.json").is_file())
        self.assertEqual(self.client.get("/api/vaults").json["active"], "Training")

    def test_rejects_path_traversal_and_sanitizes_preview(self):
        response = self.client.put("/api/notes", json={"path": "../outside.md", "content": "unsafe"})
        self.assertEqual(response.status_code, 400)
        preview = self.client.post("/api/notes/preview", json={"content": "<script>alert(1)</script>\n\n**safe**"})
        self.assertNotIn("<script>", preview.json["html"])
        self.assertIn("<strong>safe</strong>", preview.json["html"])

    def test_uploads_and_serves_local_images_with_generated_names(self):
        image_bytes = b"\x89PNG\r\n\x1a\n" + b"test-image"
        response = self.client.post(
            "/api/assets",
            data={"image": (BytesIO(image_bytes), "diagram.png")},
            content_type="multipart/form-data",
        )
        self.assertEqual(response.status_code, 201)
        filename = response.json["filename"]
        self.assertRegex(filename, r"^[a-f0-9]{32}\.png$")
        self.assertEqual((self.vault / "assets" / filename).read_bytes(), image_bytes)
        served = self.client.get(f"/api/assets/{filename}")
        self.assertEqual(served.status_code, 200)
        self.assertEqual(served.mimetype, "image/png")
        self.assertEqual(served.data, image_bytes)
        served.close()

    def test_rejects_unsupported_uploads_and_external_markdown_images(self):
        response = self.client.post(
            "/api/assets",
            data={"image": (BytesIO(b"<svg></svg>"), "image.svg")},
            content_type="multipart/form-data",
        )
        self.assertEqual(response.status_code, 400)
        preview = self.client.post(
            "/api/notes/preview",
            json={"content": "![local](/api/assets/0123456789abcdef0123456789abcdef.png)\n\n![remote](https://example.com/image.png)"},
        )
        self.assertIn('src="/api/assets/0123456789abcdef0123456789abcdef.png"', preview.json["html"])
        self.assertNotIn("https://example.com/image.png", preview.json["html"])

    def test_creates_safe_svg_snapshot_from_saved_diagram(self):
        diagram = {
            "name": "<script>Network</script>",
            "version": 1,
            "nodes": [{
                "id": "n1", "type": "Router", "name": "<script>R1</script>", "model": "Generic Router",
                "x": 20, "y": 30, "interfaces": [{"name": "GigabitEthernet0/0", "ip": "", "status": "up"}],
            }],
            "edges": [],
        }
        self.client.put("/api/diagrams", json={"path": "topology.json", "diagram": diagram})
        response = self.client.post("/api/diagrams/snapshot", json={"path": "topology.json"})
        self.assertEqual(response.status_code, 201)
        filename = response.json["filename"]
        self.assertRegex(filename, r"^[a-f0-9]{32}\.svg$")
        snapshot = self.client.get(f"/api/assets/{filename}")
        self.assertEqual(snapshot.status_code, 200)
        self.assertEqual(snapshot.mimetype, "image/svg+xml")
        self.assertIn(b"font-family=\"Inter, ui-sans-serif, system-ui", snapshot.data)
        self.assertIn(b'viewBox="0 0 200 140"', snapshot.data)
        self.assertIn(b"&lt;script&gt;R1&lt;/script&gt;", snapshot.data)
        self.assertNotIn(b"<script>", snapshot.data)
        snapshot.close()

    def test_move_note_updates_file_and_search_index(self):
        self.client.put("/api/notes", json={"path": "draft.md", "content": "VLAN operations"})
        response = self.client.patch("/api/notes", json={"source": "draft.md", "target": "02-NOC/VLAN.md"})
        self.assertEqual(response.status_code, 200)
        self.assertFalse((self.vault / "draft.md").exists())
        self.assertEqual((self.vault / "02-NOC" / "VLAN.md").read_text(), "VLAN operations")
        self.assertEqual(self.client.get("/api/search?q=VLAN").json["results"][0]["path"], "02-NOC/VLAN.md")

    def test_backlinks_find_notes_that_reference_a_note(self):
        self.client.put("/api/notes", json={"path": "target.md", "content": "Target"})
        self.client.put("/api/notes", json={"path": "source.md", "content": "See [[target]]"})
        response = self.client.get("/api/backlinks?path=target.md")
        self.assertEqual(response.json["results"], [{"path": "source.md", "title": "source"}])

    def test_saves_and_reopens_a_json_diagram(self):
        diagram = {
            "name": "Topology",
            "version": 1,
            "nodes": [{
                "id": "n1", "type": "Router", "name": "R1", "model": "Generic Router",
                "x": 20, "y": 30, "interfaces": [{"name": "GigabitEthernet0/0", "ip": "", "status": "up"}],
            }],
            "edges": [],
        }
        response = self.client.put("/api/diagrams", json={"path": "06-Diagrams/topology.json", "diagram": diagram})
        self.assertEqual(response.status_code, 200)
        loaded = self.client.get("/api/diagrams?path=06-Diagrams%2Ftopology.json").json
        self.assertEqual(loaded, diagram)

    def test_rejects_malicious_diagram_position(self):
        malicious = {
            "name": "bad",
            "version": 1,
            "nodes": [{
                "id": "n1", "type": "Router", "name": "R1", "model": "Generic Router",
                "x": '0px;" onmouseover="alert(1)', "y": 10, "interfaces": [],
            }],
            "edges": [],
        }
        response = self.client.put("/api/diagrams", json={"path": "unsafe.json", "diagram": malicious})
        self.assertEqual(response.status_code, 400)

    def test_saves_switch_vlan_and_port_assignment(self):
        switch = {
            "id": "sw1", "type": "Switch", "name": "SW1", "model": "Generic L2 Switch (8 ports)",
            "x": 20, "y": 30, "vlans": [{"id": 1, "name": "Default"}, {"id": 20, "name": "Users"}],
            "interfaces": [
                {"name": "FastEthernet0/1", "ip": "", "status": "up", "vlan": 20},
                {"name": "GigabitEthernet0/1", "ip": "", "status": "up", "vlan": 1},
            ],
        }
        laptop = {
            "id": "laptop1", "type": "Laptop", "name": "LAP1", "model": "Generic Laptop",
            "x": 180, "y": 30, "interfaces": [
                {"name": "Ethernet0", "ip": "", "status": "up"},
                {"name": "Wireless0", "ip": "", "status": "up"},
                {"name": "Ethernet1", "ip": "", "status": "up"},
            ],
        }
        diagram = {
            "name": "VLAN test", "version": 1, "nodes": [switch, laptop],
            "edges": [{
                "id": "link1", "type": "Ethernet", "source": "sw1", "sourceInterface": "FastEthernet0/1",
                "target": "laptop1", "targetInterface": "Ethernet1", "label": "",
            }],
        }
        response = self.client.put("/api/diagrams", json={"path": "switch-vlans.json", "diagram": diagram})
        self.assertEqual(response.status_code, 200)
        loaded = self.client.get("/api/diagrams?path=switch-vlans.json").json
        self.assertEqual(loaded["nodes"][0]["vlans"][1], {"id": 20, "name": "Users"})
        self.assertEqual(loaded["nodes"][0]["interfaces"][0]["vlan"], 20)
        self.assertEqual(loaded["nodes"][1]["interfaces"][2]["name"], "Ethernet1")
        self.assertEqual(loaded["edges"][0]["targetInterface"], "Ethernet1")

    def test_rejects_switch_port_assigned_to_missing_vlan(self):
        switch = {
            "id": "sw1", "type": "Switch", "name": "SW1", "model": "Generic L2 Switch",
            "x": 20, "y": 30, "vlans": [{"id": 1, "name": "Default"}],
            "interfaces": [{"name": "FastEthernet0/1", "ip": "", "status": "up", "vlan": 50}],
        }
        response = self.client.put(
            "/api/diagrams",
            json={"path": "invalid-vlan.json", "diagram": {"name": "Invalid", "version": 1, "nodes": [switch], "edges": []}},
        )
        self.assertEqual(response.status_code, 400)

    def test_rejects_switch_vlan_list_without_default_vlan(self):
        switch = {
            "id": "sw1", "type": "Switch", "name": "SW1", "model": "Generic Layer 2 Switch",
            "x": 20, "y": 30, "vlans": [{"id": 20, "name": "Users"}],
            "interfaces": [{"name": "FastEthernet0/1", "ip": "", "status": "up", "vlan": 20}],
        }
        response = self.client.put(
            "/api/diagrams",
            json={"path": "missing-default-vlan.json", "diagram": {"name": "Invalid", "version": 1, "nodes": [switch], "edges": []}},
        )
        self.assertEqual(response.status_code, 400)

    def test_mutating_api_requires_csrf_token(self):
        self.app.config["WTF_CSRF_ENABLED"] = True
        response = self.client.put("/api/notes", json={"path": "note.md", "content": "no token"})
        self.assertEqual(response.status_code, 400)
        self.assertIn("CSRF", response.json["description"])

    def test_rejects_self_connection_shape_in_saved_diagram(self):
        bad = {
            "name": "bad",
            "version": 1,
            "nodes": [{
                "id": "n1", "type": "Router", "name": "R1", "model": "Generic Router",
                "x": 0, "y": 0, "interfaces": [],
            }],
            "edges": [{"id": "e1", "type": "Ethernet", "source": "n1", "target": "n1"}],
        }
        response = self.client.put("/api/diagrams", json={"path": "bad.json", "diagram": bad})
        self.assertEqual(response.status_code, 400)


if __name__ == "__main__":
    unittest.main()
