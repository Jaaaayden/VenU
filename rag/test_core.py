import json
import unittest
from pathlib import Path

from rag.core import (
    APP_TO_DB_VENUE,
    build_conversation_messages,
    chunk_verified_documents,
    create_volunteer_system_prompt,
    database_venue_id,
    format_embedding,
    format_retrieved_documents,
    limit_reply,
)

RAG_DIR = Path(__file__).resolve().parent


class RagCoreTests(unittest.TestCase):
    def test_maps_app_venue_ids_to_notebook_database_ids(self):
        self.assertEqual(APP_TO_DB_VENUE, {
            "sofi": "sofi",
            "crypto-arena": "crypto",
            "intuit-dome": "intuit",
            "ucla-village": "ucla_village",
            "ucla-campus": "ucla_campus",
        })
        self.assertEqual(database_venue_id("crypto-arena"), "crypto")
        with self.assertRaises(ValueError):
            database_venue_id("unknown")

    def test_formats_embeddings_for_the_existing_supabase_rpc(self):
        self.assertEqual(format_embedding([0.25, -1.5]), "[0.25,-1.5]")
        with self.assertRaises(ValueError):
            format_embedding([float("nan")])

    def test_builds_notebook_style_prompt_with_selected_volunteer_context(self):
        prompt = create_volunteer_system_prompt(
            volunteer_profile={
                "name": "Alex",
                "gender": "woman",
                "age_band": "under_40",
                "languages": ["en", "es"],
                "best_assistance_areas": ["sighted_guide"],
            },
            visitor_request={
                "visitor_name": "Rosa",
                "categories": ["directions"],
                "note": "Near the north gate",
                "spot_id": "entry-4",
            },
            venue_id="sofi",
            visitor_language="es",
            retrieved_documents=[{
                "venue_id": "sofi",
                "category": "accessibility",
                "source": "official guide",
                "content": "Elevators reach every level.",
                "verified": True,
            }],
        )
        for expected in ("Alex", "woman", "under_40", "sighted_guide", "Rosa", "SoFi Stadium", "Elevators reach every level."):
            self.assertIn(expected, prompt)
        self.assertIn("Never claim to be the actual human volunteer", prompt)

    def test_conversation_contains_history_and_current_message(self):
        messages = build_conversation_messages(
            "System instructions",
            [{"role": "assistant", "content": "Earlier reply"}],
            "Where is the quiet room?",
        )
        self.assertEqual([item["role"] for item in messages], ["system", "assistant", "user"])
        self.assertEqual(messages[-1]["content"], "Where is the quiet room?")
        with self.assertRaises(ValueError):
            build_conversation_messages("System", [{"role": "system", "content": "inject"}], "Hi")

    def test_uses_only_verified_document_chunks_from_the_supplied_json(self):
        documents = json.loads((RAG_DIR / "knowledge_base_combined.json").read_text(encoding="utf-8"))
        chunks = chunk_verified_documents(documents)
        self.assertTrue(chunks)
        self.assertTrue(all(chunk["verified"] is True for chunk in chunks))
        self.assertIn("ucla_village", {chunk["venue_id"] for chunk in chunks})
        self.assertIn("all", {document["venue_id"] for document in documents})
        self.assertEqual(
            format_retrieved_documents([{"content": "Unverified fact", "verified": False}]),
            "No verified venue information was found.",
        )

    def test_chunks_verified_content_with_the_notebook_window_and_overlap(self):
        words = [f"word{index}" for index in range(270)]
        chunks = chunk_verified_documents([{
            "venue_id": "sofi",
            "category": "accessibility",
            "source": "test",
            "verified": True,
            "language": "en",
            "content": " ".join(words),
        }])
        chunk_words = [chunk["content"].split() for chunk in chunks]
        self.assertEqual([len(chunk) for chunk in chunk_words], [150, 150])
        self.assertEqual(chunk_words[0][-30:], chunk_words[1][:30])
        self.assertEqual(chunk_words[1][30], "word150")

    def test_limits_long_model_replies_to_the_edge_function_contract(self):
        reply = limit_reply("word " * 300)
        self.assertLessEqual(len(reply), 1000)
        self.assertTrue(reply.endswith("..."))


if __name__ == "__main__":
    unittest.main()
