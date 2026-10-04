import json
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from bs4 import BeautifulSoup

from ingestion.adapters.eurodesk_learning import (
    EurodeskLearningImporter,
    EurodeskUpstreamError,
    parse_programme,
)
from ingestion.management.commands.import_opportunity_snapshot import snapshot_document
from opportunities.models import ActionKind, OpportunityKind

FIXTURE = Path(__file__).parent / "fixtures" / "eurodesk_learning_search.json"
SOURCE_CONFIGURATION = {
    "page_url": "https://programmes.eurodesk.eu/learning",
    "search_url": "https://programmes.eurodesk.eu/search",
    "subcategories": [
        "scholarships",
        "youth exchanges",
        "training courses",
        "travel grants",
    ],
}


def fixture_payload():
    return json.loads(FIXTURE.read_text())


def importer(client=None, configuration=None):
    source = SimpleNamespace(
        adapter_key="eurodesk_learning.v1",
        configuration=configuration or SOURCE_CONFIGURATION,
    )
    return EurodeskLearningImporter(source, client=client, sleep=lambda _seconds: None)


def test_fetches_learning_filters_and_all_translations():
    calls = []

    def handler(request: httpx.Request):
        calls.append(request)
        if request.url.path == "/learning":
            return httpx.Response(200, text="<html>Learning</html>")
        assert request.url.path == "/search"
        assert request.headers["X-Requested-With"] == "XMLHttpRequest"
        params = request.url.params
        assert params["subcategories[scholarships]"] == "scholarships"
        assert params["subcategories[training courses]"] == "training courses"
        return httpx.Response(200, json=fixture_payload())

    client = httpx.Client(transport=httpx.MockTransport(handler))
    expected, records = importer(client).fetch_records()

    assert expected == 3
    assert len(records) == 3
    assert {record.programme_id for record in records} == {"20791", "20800"}
    assert len(calls) == 2


def test_fetches_current_wrapped_html_response_shape():
    payload = fixture_payload()
    payload["open"] = {"html": payload["open"], "starts": True}
    payload["upcoming"] = {"html": payload["upcoming"], "starts": False}
    client = httpx.Client(
        transport=httpx.MockTransport(
            lambda request: (
                httpx.Response(200, text="Learning")
                if request.url.path == "/learning"
                else httpx.Response(200, json=payload)
            )
        )
    )

    expected, records = importer(client).fetch_records()

    assert expected == 3
    assert {record.external_id for record in records} == {
        "20791-eu",
        "20791-fr",
        "20800-eu",
    }


def test_fetches_every_paginated_response():
    fixture = fixture_payload()
    calls = []

    def handler(request: httpx.Request):
        calls.append(request)
        if request.url.path == "/learning":
            return httpx.Response(200, text="Learning")
        page = request.url.params.get("page")
        if page is None:
            return httpx.Response(
                200,
                json={
                    "count": fixture["count"],
                    "open": {"html": fixture["open"], "starts": True},
                    "upcoming": {"html": "", "starts": True},
                    "has-more": True,
                },
            )
        assert page == "2"
        return httpx.Response(
            200,
            json={
                "count": fixture["count"],
                "open": None,
                "upcoming": {"html": fixture["upcoming"], "starts": True},
                "has-more": False,
            },
        )

    client = httpx.Client(transport=httpx.MockTransport(handler))
    expected, records = importer(client).fetch_records()

    assert expected == 3
    assert len(records) == 3
    assert len(calls) == 3


def test_maps_learning_programme_with_deadline_and_sanitized_html():
    payload = fixture_payload()
    client = httpx.Client(
        transport=httpx.MockTransport(
            lambda request: (
                httpx.Response(200, text="Learning")
                if request.url.path == "/learning"
                else httpx.Response(200, json=payload)
            )
        )
    )
    _expected, records = importer(client).fetch_records()
    programme = next(item for item in records if item.external_id == "20791-eu")
    candidate = importer().to_candidate(programme)

    assert candidate.external_id == "20791-eu"
    assert candidate.kind == OpportunityKind.OTHER
    assert candidate.language == "en"
    assert candidate.starts_at is None
    assert candidate.ends_at is None
    assert candidate.application_deadline_at.isoformat().startswith("2026-08-16T23:59:59")
    assert candidate.action_kind == ActionKind.APPLY
    assert candidate.organizer_name == "Eurodesk Brussels Link"
    assert "<script" not in candidate.description
    assert "<style" not in candidate.description
    assert "alert('unsafe')" not in candidate.description
    assert "color: red" not in candidate.description
    assert candidate.raw_payload["subcategory"] == "Training courses"
    assert "alert('unsafe')" in candidate.raw_payload["raw_html"]


def test_source_document_preserves_and_locks_eurodesk_facts():
    template = BeautifulSoup(fixture_payload()["open"], "html.parser").select_one(
        'template[data-hash="20791-eu"]'
    )
    programme = parse_programme(template, "https://programmes.eurodesk.eu/learning")

    document = importer().to_document(programme)

    locked = document.structured_values["locked"]
    assert document.source_entity_id == "20791"
    assert document.source_language == "en"
    assert document.parser_version == "eurodesk-reader-v3.1"
    assert locked["application_deadline_at"].startswith("2026-08-16T23:59:59")
    assert locked["application_deadline_at_precision"] == "DATE"
    assert locked["action_kind"] == "APPLY"
    assert locked["action_url"] == programme.action_url
    assert programme.raw_html == document.raw_payload["raw_html"]


def test_legacy_snapshot_recovers_original_source_language():
    template = BeautifulSoup(fixture_payload()["open"], "html.parser").select_one(
        'template[data-hash="20791-fr"]'
    )
    programme = parse_programme(template, "https://programmes.eurodesk.eu/learning")
    candidate = importer().to_candidate(programme)

    document = snapshot_document(
        "eurodesk_learning.v1",
        candidate.model_dump(mode="json"),
    )

    assert candidate.language == "en"
    assert document.source_language == "fr"


def test_national_edition_codes_are_mapped_to_content_languages():
    template = BeautifulSoup(
        """
        <template id="programme" data-hash="100-ua">
          <div data-role="hero"></div>
          <div data-role="title"><div>Українська можливість</div></div>
          <div data-role="body"><p>Опис</p></div>
        </template>
        """,
        "html.parser",
    ).select_one("template")

    record = parse_programme(template, "https://programmes.eurodesk.eu/learning")

    assert record.language == "uk"


def test_rejects_incomplete_programme_count():
    payload = fixture_payload()
    payload["count"] = 3
    client = httpx.Client(
        transport=httpx.MockTransport(
            lambda request: (
                httpx.Response(200, text="Learning")
                if request.url.path == "/learning"
                else httpx.Response(200, json=payload)
            )
        )
    )

    with pytest.raises(EurodeskUpstreamError, match="Expected 3 programmes"):
        importer(client).fetch_records()


def test_requires_complete_database_configuration():
    with pytest.raises(ValueError, match="Invalid source configuration"):
        importer(configuration={"page_url": "https://programmes.eurodesk.eu/learning"})
