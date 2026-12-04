"""Official GenLayer Direct Mode; web/model hosts are mocked, never live evidence."""
from pathlib import Path
import copy
import datetime
import hashlib
import json
import re
import pytest
from gltest.direct import VMContext, deploy_contract

ROOT = Path(__file__).resolve().parents[1]
A, B = ["0x" + c * 40 for c in "12"]
BASE = 1796352000
URL = "https://reference.example/archive.txt"
CLAIM = "The archive preserves each document revision as an immutable record."
SOURCE = "Independent test fixture. " + CLAIM + " This is a technical reference, not a legal opinion."


def sha(s):
    return hashlib.sha256(s.encode()).hexdigest()


def canonical(v):
    return json.dumps(v, sort_keys=True, separators=(",", ":"), ensure_ascii=True)


def clock(vm, stamp):
    import genlayer as gl
    date = datetime.datetime.fromtimestamp(stamp, datetime.timezone.utc).isoformat()
    vm.warp(date)
    gl.message.datetime = date


@pytest.fixture
def env():
    vm = VMContext()
    with vm.activate():
        c = deploy_contract(ROOT / "contracts/citation_desk.py", vm)
        from genlayer import Address
        vm.sender = Address(A)
        clock(vm, BASE)
        yield vm, c


def register(c, **changes):
    row = dict(claim=CLAIM, url=URL, source_sha256=sha(SOURCE), quote=CLAIM)
    args = dict(title="Technical memo", body=CLAIM, citations_json=json.dumps([row]), parent_id="", nonce="a" * 64)
    args.update(changes)
    return c.register_document(**args)


def mock(vm, body=SOURCE, status=200, result=None):
    vm.clear_mocks()
    vm.mock_web(re.escape(URL), {"status": status, "body": body})
    value = result if result is not None else {"relation": "supported", "support_quote": CLAIM}
    raw = value if isinstance(value, str) else json.dumps(value)
    vm.mock_llm("CITATIONDESK_ASSESS", json.dumps(raw))


def reviewed(env, **kw):
    vm, c = env
    vid = register(c)
    mock(vm, **kw)
    rid = c.assess_document(vid)
    return vid, rid, json.loads(c.get_review(rid))


def test_register_assess_publish_revoke_history(env):
    vm, c = env
    vid, rid, r = reviewed(env)
    assert vm.run_validator() is True
    assert r["assessment"]["publishable"] is True
    assert r["assessment"]["findings"][0]["source"]["body"] == SOURCE
    assert r["assessment"]["findings"][0]["source"]["hash"] == sha(SOURCE)
    assert r["statement_hash"] == sha(canonical(json.loads(c.get_document(vid))["statement"]))
    lid = c.publish_document(vid, rid)
    release = json.loads(c.get_release(lid))
    payload = copy.deepcopy(release)
    payload.pop("id")
    assert lid == "cdp_" + sha(canonical(payload))
    assert release["assessment_hash"] == sha(canonical(r))
    assert json.loads(c.list_releases(0, 20)) == [lid]
    assert c.revoke_document(vid, "Author withdraws the published version") == vid
    assert json.loads(c.get_document(vid))["revoked"] is True
    assert json.loads(c.get_release(lid)) == release
    assert json.loads(c.get_review(rid)) == r


@pytest.mark.parametrize("method", ["assess", "publish", "revoke", "revise"])
def test_owner_authority(env, method):
    vm, c = env
    vid, rid, _ = reviewed(env)
    from genlayer import Address
    with vm.prank(Address(B)), pytest.raises(Exception, match="owner_only"):
        if method == "assess": c.assess_document(vid)
        elif method == "publish": c.publish_document(vid, rid)
        elif method == "revoke": c.revoke_document(vid, "Forged revocation")
        else: register(c, parent_id=vid, nonce="b" * 64)


def test_revision_does_not_inherit_approval(env):
    vm, c = env
    first, rid, before = reviewed(env)
    second = register(c, body=CLAIM + " Added paragraph.", parent_id=first, nonce="b" * 64)
    assert first != second
    assert json.loads(c.get_document(second))["review_id"] == ""
    with pytest.raises(Exception, match="exact_current_review_required"):
        c.publish_document(second, rid)
    assert json.loads(c.get_review(rid)) == before


def test_current_review_and_expiry(env):
    vm, c = env
    vid, old, _ = reviewed(env)
    current = c.assess_document(vid)
    with pytest.raises(Exception, match="exact_current_review_required"):
        c.publish_document(vid, old)
    clock(vm, BASE + 86400)
    with pytest.raises(Exception, match="review_not_publishable_or_expired"):
        c.publish_document(vid, current)
    mock(vm)
    fresh = c.assess_document(vid)
    assert c.publish_document(vid, fresh).startswith("cdp_")
    with pytest.raises(Exception, match="version_closed"):
        c.publish_document(vid, fresh)


@pytest.mark.parametrize("body,status,reason", [(SOURCE + "changed",200,"source_changed"),
    ("x"*16001,200,"size_rejected"), ("short",200,"size_rejected"),
    (SOURCE,404,"http_error"), ("<!doctype html>" + SOURCE,200,"unsupported_content")])
def test_bad_sources_cannot_publish(env, body, status, reason):
    vm, c = env
    vid, rid, r = reviewed(env, body=body, status=status)
    assert vm.run_validator() is True
    assert r["assessment"]["publishable"] is False
    assert r["assessment"]["findings"][0]["reason"] == reason
    with pytest.raises(Exception, match="review_not_publishable_or_expired"):
        c.publish_document(vid, rid)


@pytest.mark.parametrize("result", ["{", "[]", '{"relation":"supported","relation":"supported","support_quote":"x"}',
    {"relation":"supported","support_quote":"A fabricated quotation that does not exist."},
    {"relation":"supported","support_quote":CLAIM,"publishable":True},
    {"relation":"inconclusive","support_quote":CLAIM}, {"relation":"approved","support_quote":CLAIM}])
def test_malformed_or_injected_model_response(env, result):
    vm, c = env
    vid, rid, r = reviewed(env, result=result)
    assert vm.run_validator() is True
    assert r["assessment"]["findings"][0]["reason"] == "invalid_model_response"
    assert r["assessment"]["publishable"] is False


def test_missing_exact_quote(env):
    vm, c = env
    row = dict(claim=CLAIM,url=URL,source_sha256=sha(SOURCE),quote="This quotation does not appear anywhere.")
    vid = register(c,citations_json=json.dumps([row]))
    mock(vm)
    r = json.loads(c.get_review(c.assess_document(vid)))
    assert r["assessment"]["findings"][0]["reason"] == "quote_missing"


def test_contradiction_is_retained_but_blocks_publication(env):
    vm,c = env
    vid,rid,r = reviewed(env,result={"relation":"contradicted","support_quote":CLAIM})
    assert r["assessment"]["findings"][0]["relation"] == "contradicted"
    assert vm.run_validator() is True
    with pytest.raises(Exception,match="review_not_publishable_or_expired"):
        c.publish_document(vid,rid)


@pytest.mark.parametrize("url", ["http://reference.example/x", "https://user@reference.example/x",
    "https://one@same.example/x", "https://two@same.example/x", "https://reference.example:443/x",
    "https://127.0.0.1/x", "https://reference.example\\@evil.example/x", "https://reference.example/%2f",
    "https://reference.example/a/../x", "https://reference.example/x?draft=1"])
def test_ambiguous_urls(env,url):
    _,c = env
    row=dict(claim=CLAIM,url=url,quote=CLAIM,source_sha256=sha(SOURCE))
    with pytest.raises(Exception): register(c,citations_json=json.dumps([row]))


def test_concurrency_duplicate_and_pagination(env):
    vm,c = env
    first=register(c)
    from genlayer import Address
    with vm.prank(Address(B)): second=register(c)
    assert first != second
    with pytest.raises(Exception,match="duplicate_version"): register(c)
    assert json.loads(c.list_versions(1,1)) == [second]
    with pytest.raises(Exception,match="invalid_page"): c.list_versions(0,0)


def test_validator_independent_source_disagreement(env):
    vm,c = env
    vid,rid,r=reviewed(env)
    mock(vm,body=SOURCE+"changed")
    assert vm.run_validator() is False


def test_validator_independent_model_disagreement(env):
    vm,c = env
    reviewed(env)
    mock(vm,result={"relation":"inconclusive","support_quote":""})
    assert vm.run_validator() is False


def test_nondet_closure_serializes(env):
    vm,c=env
    vm.check_pickling = True
    reviewed(env)
    assert vm.run_validator() is True


@pytest.mark.parametrize("rows", [[],[{}],[{"claim":"not in document","url":URL,"source_sha256":sha(SOURCE),"quote":CLAIM}]])
def test_manifest_rejections(env,rows):
    _,c=env
    with pytest.raises(Exception): register(c,citations_json=json.dumps(rows))


@pytest.mark.parametrize("field", ["statement_hash", "publishable", "index", "citation_hash", "relation", "reason", "support_quote", "source_hash", "source_body", "source_status"])
def test_validator_checks_every_exported_commitment(env,field):
    vm,c=env
    _,_,r=reviewed(env)
    value=copy.deepcopy(r["assessment"])
    if field in ("statement_hash","publishable"):
        value[field]=False if field=="publishable" else "0"*64
    elif field.startswith("source_"):
        value["findings"][0]["source"][field[7:]]=999 if field=="source_status" else "forged"
    else:
        value["findings"][0][field]=999 if field=="index" else "forged"
    assert vm.run_validator(leader_result=canonical(value)) is False


def test_every_citation_is_required(env):
    vm,c=env
    other="Unavailable sources cannot establish support."
    rows=[dict(claim=CLAIM,url=URL,quote=CLAIM,source_sha256=sha(SOURCE)),
          dict(claim=other,url="https://other.example/reference.txt",quote=other,source_sha256=sha(other))]
    vid=register(c,body=CLAIM+" "+other,citations_json=json.dumps(rows))
    mock(vm)
    vm.mock_web(re.escape("https://other.example/reference.txt"),{"status":404,"body":"Missing"})
    rid=c.assess_document(vid)
    r=json.loads(c.get_review(rid))
    assert r["assessment"]["findings"][0]["relation"]=="supported"
    assert r["assessment"]["publishable"] is False
    with pytest.raises(Exception,match="review_not_publishable_or_expired"): c.publish_document(vid,rid)


def test_revoked_draft_cannot_assess_or_publish(env):
    vm,c=env
    vid,rid,_=reviewed(env)
    c.revoke_document(vid,"withdrawn")
    with pytest.raises(Exception,match="version_closed"): c.assess_document(vid)
    with pytest.raises(Exception,match="version_closed"): c.publish_document(vid,rid)


def test_missing_timestamp_rejected(env):
    _,c=env
    import genlayer as gl
    gl.message.datetime=None
    with pytest.raises(Exception,match="network_time_unavailable"): register(c)


def test_structured_sdk_dictionary_result(env,monkeypatch):
    vm,c=env
    import genlayer as gl
    vid=register(c)
    mock(vm)
    seen=[]
    def structured(prompt,**options):
        seen.append(options)
        return {"relation":"supported","support_quote":CLAIM}
    monkeypatch.setattr(gl.nondet,"exec_prompt",structured)
    rid=c.assess_document(vid)
    assert json.loads(c.get_review(rid))["assessment"]["publishable"] is True
    assert seen and seen[0]["response_format"]=="json"
    assert vm.run_validator() is True
