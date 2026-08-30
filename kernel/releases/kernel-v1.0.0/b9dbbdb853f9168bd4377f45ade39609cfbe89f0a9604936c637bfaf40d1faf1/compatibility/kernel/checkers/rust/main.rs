use std::{
    collections::{HashMap, HashSet},
    env, fs,
    io::Read,
    process,
};

const MAX_PROOF_BYTES: u64 = 1 << 20;
const MAX_FORMULA_DEPTH: u32 = 64;
const MAX_CONTEXT_SIZE: usize = 256;
const MAX_TAPE_LENGTH: u32 = 65_536;
const MAX_TAPE_JUDGMENT_BYTES: usize = 512 << 10;
const MAX_JUDGMENT_BYTES: usize = 65_536;
const MAX_JOURNAL_BYTES: usize = 16 << 20;
const MAX_STATE_BYTES: u64 = 2_165;
const MAX_GENERATION_BYTES: u64 = 128;
const MAX_INDEX_BYTES: u64 = 8 << 10;

fn reject() -> ! {
    println!("REJECT");
    process::exit(1)
}

fn node(data: &[u8]) -> Option<(u8, &[u8], usize)> {
    if data.len() < 5 {
        return None;
    }
    let n = u32::from_be_bytes(data[1..5].try_into().ok()?) as usize;
    let end = 5usize.checked_add(n)?;
    if end > data.len() {
        return None;
    }
    Some((data[0], &data[5..end], end))
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct Term(u32);

#[derive(Clone, Debug, PartialEq, Eq)]
enum Formula {
    Member(Term, Term),
    Equal(Term, Term),
    False,
    Implies(Box<Formula>, Box<Formula>),
    Forall(Box<Formula>),
}

fn v(i: u32) -> Term {
    Term(i)
}
fn mem(a: u32, b: u32) -> Formula {
    Formula::Member(v(a), v(b))
}
fn eq(a: u32, b: u32) -> Formula {
    Formula::Equal(v(a), v(b))
}
fn imp(a: Formula, b: Formula) -> Formula {
    Formula::Implies(Box::new(a), Box::new(b))
}
fn all(a: Formula) -> Formula {
    Formula::Forall(Box::new(a))
}
fn neg(a: Formula) -> Formula {
    imp(a, Formula::False)
}
fn conj(a: Formula, b: Formula) -> Formula {
    neg(imp(a, neg(b)))
}
fn disj(a: Formula, b: Formula) -> Formula {
    imp(neg(a), b)
}
fn iff(a: Formula, b: Formula) -> Formula {
    conj(imp(a.clone(), b.clone()), imp(b, a))
}
fn exists(a: Formula) -> Formula {
    neg(all(neg(a)))
}

fn zf_axioms() -> Vec<Formula> {
    let ext = all(all(imp(all(iff(mem(0, 2), mem(0, 1))), eq(1, 0))));
    let empty = exists(all(neg(mem(0, 1))));
    let pair = all(all(exists(all(iff(mem(0, 1), disj(eq(0, 3), eq(0, 2)))))));
    let union = all(exists(all(iff(
        mem(0, 1),
        exists(conj(mem(0, 3), mem(1, 0))),
    ))));
    let power = all(exists(all(iff(mem(0, 1), all(imp(mem(0, 1), mem(0, 3)))))));
    let empty_member = exists(conj(mem(0, 1), all(neg(mem(0, 1)))));
    let successor = exists(conj(
        mem(0, 2),
        all(iff(mem(0, 1), disj(mem(0, 2), eq(0, 2)))),
    ));
    let infinity = exists(conj(empty_member, all(imp(mem(0, 1), successor))));
    let foundation = all(imp(
        exists(mem(0, 1)),
        exists(conj(mem(0, 1), all(imp(mem(0, 2), neg(mem(0, 1)))))),
    ));
    vec![ext, empty, pair, union, power, infinity, foundation]
}

fn encode_term(t: &Term) -> Vec<u8> {
    let mut p = t.0.to_be_bytes().to_vec();
    let mut out = vec![1];
    out.extend_from_slice(&(p.len() as u32).to_be_bytes());
    out.append(&mut p);
    out
}
fn encode_formula(f: &Formula) -> Vec<u8> {
    let (tag, mut p) = match f {
        Formula::Member(a, b) => (2, {
            let mut x = encode_term(a);
            x.extend(encode_term(b));
            x
        }),
        Formula::Equal(a, b) => (3, {
            let mut x = encode_term(a);
            x.extend(encode_term(b));
            x
        }),
        Formula::False => (4, vec![]),
        Formula::Implies(a, b) => (5, {
            let mut x = encode_formula(a);
            x.extend(encode_formula(b));
            x
        }),
        Formula::Forall(a) => (6, encode_formula(a)),
    };
    let mut out = vec![tag];
    out.extend_from_slice(&(p.len() as u32).to_be_bytes());
    out.append(&mut p);
    out
}

fn foundation_manifest() -> Vec<u8> {
    let mut p = vec![0, 1, 1, 1, 5, 2, 3, 4, 5, 6, 14];
    p.extend(1u8..=14);
    let axioms = zf_axioms();
    p.push(axioms.len() as u8);
    for (tag, axiom) in (15u8..=21).zip(axioms.iter()) {
        p.push(tag);
        p.extend(encode_formula(axiom));
    }
    p.extend([2, 22, 23]);
    let mut out = b"WRFM\0\x01\x01".to_vec();
    out.extend_from_slice(&(p.len() as u32).to_be_bytes());
    out.extend(p);
    out
}

fn instantiate(f: &Formula, slots: &[u32], binders: u32) -> Option<Formula> {
    let rt = |t: &Term| -> Option<Term> {
        if t.0 < binders {
            Some(t.clone())
        } else {
            Some(Term(
                slots.get((t.0 - binders) as usize)?.checked_add(binders)?,
            ))
        }
    };
    Some(match f {
        Formula::Member(a, b) => Formula::Member(rt(a)?, rt(b)?),
        Formula::Equal(a, b) => Formula::Equal(rt(a)?, rt(b)?),
        Formula::False => Formula::False,
        Formula::Implies(a, b) => imp(
            instantiate(a, slots, binders)?,
            instantiate(b, slots, binders)?,
        ),
        Formula::Forall(a) => all(instantiate(a, slots, binders.checked_add(1)?)?),
    })
}

fn universal_close(mut f: Formula, n: u32) -> Formula {
    for _ in 0..n {
        f = all(f);
    }
    f
}
fn separation_instance(template: &Formula, parameters: u32) -> Option<Formula> {
    let mut slots = vec![0];
    slots.extend((0..parameters).map(|i| i + 3));
    let pred = instantiate(template, &slots, 0)?;
    Some(universal_close(
        all(exists(all(iff(mem(0, 1), conj(mem(0, 2), pred))))),
        parameters,
    ))
}
fn replacement_instance(template: &Formula, parameters: u32) -> Option<Formula> {
    let mut xy = vec![0, 1];
    xy.extend((0..parameters).map(|i| i + 3));
    let mut xz = vec![0, 2];
    xz.extend((0..parameters).map(|i| i + 4));
    let mut image_slots = vec![1, 0];
    image_slots.extend((0..parameters).map(|i| i + 4));
    let phi_xy = instantiate(template, &xy, 0)?;
    let phi_xz = instantiate(template, &xz, 0)?;
    let unique = all(imp(phi_xz, eq(0, 1)));
    let functional = all(imp(mem(0, 1), exists(conj(phi_xy, unique))));
    let image = exists(conj(mem(0, 3), instantiate(template, &image_slots, 0)?));
    let result = exists(all(iff(mem(0, 1), image)));
    Some(universal_close(all(imp(functional, result)), parameters))
}

fn parse_term(data: &[u8], scope: u32) -> Option<(Term, usize)> {
    let (tag, payload, used) = node(data)?;
    if tag != 1 || payload.len() != 4 {
        return None;
    }
    let index = u32::from_be_bytes(payload.try_into().ok()?);
    (index < scope).then_some((Term(index), used))
}

fn parse_formula(data: &[u8], scope: u32, level: u32) -> Option<(Formula, usize)> {
    if level > MAX_FORMULA_DEPTH {
        return None;
    }
    let Some((tag, payload, used)) = node(data) else {
        return None;
    };
    let value = match tag {
        2 | 3 => {
            let (left, left_used) = parse_term(payload, scope)?;
            let (right, right_used) = parse_term(&payload[left_used..], scope)?;
            if left_used + right_used != payload.len() {
                return None;
            }
            if tag == 2 {
                Formula::Member(left, right)
            } else {
                Formula::Equal(left, right)
            }
        }
        4 if payload.is_empty() => Formula::False,
        5 => {
            let (left, left_used) = parse_formula(payload, scope, level + 1)?;
            let (right, right_used) = parse_formula(&payload[left_used..], scope, level + 1)?;
            if left_used + right_used != payload.len() {
                return None;
            }
            Formula::Implies(Box::new(left), Box::new(right))
        }
        6 => {
            let inner_scope = scope.checked_add(1)?;
            let (body, body_used) = parse_formula(payload, inner_scope, level + 1)?;
            if body_used != payload.len() {
                return None;
            }
            Formula::Forall(Box::new(body))
        }
        _ => return None,
    };
    Some((value, used))
}

fn scan_term(data: &[u8], scope: u32) -> Option<usize> {
    let (tag, payload, used) = node(data)?;
    if tag != 1 || payload.len() != 4 {
        return None;
    }
    (u32::from_be_bytes(payload.try_into().ok()?) < scope).then_some(used)
}

fn scan_formula(data: &[u8], scope: u32, level: u32) -> Option<usize> {
    if level > MAX_FORMULA_DEPTH {
        return None;
    }
    let (tag, payload, used) = node(data)?;
    match tag {
        2 | 3 => {
            let left = scan_term(payload, scope)?;
            let right = scan_term(&payload[left..], scope)?;
            if left + right != payload.len() {
                return None;
            }
        }
        4 if payload.is_empty() => {}
        5 => {
            let left = scan_formula(payload, scope, level + 1)?;
            let right = scan_formula(&payload[left..], scope, level + 1)?;
            if left + right != payload.len() {
                return None;
            }
        }
        6 => {
            let inner_scope = scope.checked_add(1)?;
            if scan_formula(payload, inner_scope, level + 1)? != payload.len() {
                return None;
            }
        }
        _ => return None,
    }
    Some(used)
}

fn take_u32(data: &[u8], offset: &mut usize) -> Option<u32> {
    let end = offset.checked_add(4)?;
    let value = u32::from_be_bytes(data.get(*offset..end)?.try_into().ok()?);
    *offset = end;
    Some(value)
}

struct JudgmentScan {
    depth: u32,
    count: usize,
    first_end: usize,
    used: usize,
}

fn borrow_bare_judgment<'a>(data: &'a [u8], scan: &JudgmentScan) -> Option<ExtendedJudgment<'a>> {
    let mut offset = 8;
    let mut context = FormulaContext::with_capacity(scan.count);
    if scan.count > 0 {
        context.push(data.get(offset..scan.first_end)?);
        offset = scan.first_end;
        for _ in 1..scan.count {
            let start = offset;
            offset = offset.checked_add(scan_formula(data.get(offset..)?, scan.depth, 1)?)?;
            context.push(data.get(start..offset)?);
        }
    }
    Some(ExtendedJudgment {
        depth: scan.depth,
        context,
        conclusion: data.get(offset..scan.used)?,
    })
}

fn scan_judgment(data: &[u8]) -> Option<JudgmentScan> {
    let mut offset = 0;
    let depth = take_u32(data, &mut offset)?;
    let count = take_u32(data, &mut offset)? as usize;
    if count > MAX_CONTEXT_SIZE {
        return None;
    }
    let mut first_end = offset;
    for index in 0..count {
        offset = offset.checked_add(scan_formula(&data[offset..], depth, 1)?)?;
        if offset > MAX_JUDGMENT_BYTES {
            return None;
        }
        if index == 0 {
            first_end = offset;
        }
    }
    offset = offset.checked_add(scan_formula(&data[offset..], depth, 1)?)?;
    Some(JudgmentScan { depth, count, first_end, used: offset })
}


fn check_proof(data: &[u8]) -> Option<&[u8]> {
    if data.len() < 11 || data.len() > 1 << 20 || &data[..7] != b"WRPF\0\x01\x01" {
        return None;
    }
    if u32::from_be_bytes(data[7..11].try_into().ok()?) as usize != data.len() - 11 {
        return None;
    }
    let payload = &data[11..];
    let (_, _, claim_len) = node(payload)?;
    let claim = &payload[..claim_len];
    if scan_formula(claim, 0, 1)? != claim.len() || payload.len() < claim_len + 4 {
        return None;
    }
    let count = u32::from_be_bytes(payload[claim_len..claim_len + 4].try_into().ok()?);
    if count == 0 || count > MAX_TAPE_LENGTH {
        return None;
    }
    let mut rest = &payload[claim_len + 4..];
    let mut extended_steps: Vec<ExtendedJudgment> = Vec::with_capacity(count as usize);
    let no_objects = HashSet::new();
    let mut tape_judgment_bytes = 0usize;
    for _ in 0..count {
        let (rule, body, used) = node(rest)?;
        rest = &rest[used..];
        let scan = scan_judgment(body)?;
        let judgment_bytes = scan.used;
        if judgment_bytes > MAX_JUDGMENT_BYTES {
            return None;
        }
        tape_judgment_bytes = tape_judgment_bytes.checked_add(judgment_bytes)?;
        if tape_judgment_bytes > MAX_TAPE_JUDGMENT_BYTES {
            return None;
        }
        let extended_judgment = borrow_bare_judgment(body, &scan)?;
        let mut offset = judgment_bytes;
        match rule {
            1..=14 => validate_primitive_rule(
                rule,
                body,
                &mut offset,
                &extended_judgment,
                &extended_steps,
                &no_objects,
            )?,
            15..=21 => {
                let expected = encode_formula(zf_axioms().get((rule - 15) as usize)?);
                if offset != body.len()
                    || extended_judgment.depth != 0
                    || !extended_judgment.context.is_empty()
                    || extended_judgment.conclusion != expected
                {
                    return None;
                }
            }
            22 | 23 => {
                let parameters = take_u32(body, &mut offset)?;
                if parameters > 32 {
                    return None;
                }
                let scope = parameters.checked_add(if rule == 22 { 1 } else { 2 })?;
                let (template, n) = parse_formula(&body[offset..], scope, 1)?;
                offset += n;
                let expected = if rule == 22 {
                    separation_instance(&template, parameters)?
                } else {
                    replacement_instance(&template, parameters)?
                };
                if offset != body.len()
                    || extended_judgment.depth != 0
                    || !extended_judgment.context.is_empty()
                    || extended_judgment.conclusion != encode_formula(&expected)
                {
                    return None;
                }
            }
            _ => return None,
        }
        if offset != body.len() {
            return None;
        }
        extended_steps.push(extended_judgment);
    }
    let final_judgment = extended_steps.last()?;
    if !rest.is_empty()
        || final_judgment.depth != 0
        || !final_judgment.context.is_empty()
        || final_judgment.conclusion != claim
    {
        return None;
    }
    Some(claim)
}

#[derive(Clone)]
struct CorpusEntry {
    id: [u8; 32],
    kind: u8,
    content: Vec<u8>,
    dependencies: Vec<(u8, [u8; 32])>,
    formula: Vec<u8>,
    evidence: Option<Vec<u8>>,
}

fn take_id(data: &[u8], offset: &mut usize) -> Option<[u8; 32]> {
    let end = offset.checked_add(32)?;
    let id = data.get(*offset..end)?.try_into().ok()?;
    *offset = end;
    Some(id)
}

fn scan_extended_term(data: &[u8], scope: u32, objects: &mut HashSet<[u8; 32]>) -> Option<usize> {
    let (tag, payload, used) = node(data)?;
    match tag {
        1 if payload.len() == 4 && u32::from_be_bytes(payload.try_into().ok()?) < scope => {}
        7 if payload.len() == 32 => {
            objects.insert(payload.try_into().ok()?);
        }
        _ => return None,
    }
    Some(used)
}

fn scan_extended_term_len(data: &[u8], scope: u32) -> Option<usize> {
    let (tag, payload, used) = node(data)?;
    match tag {
        1 if payload.len() == 4 && u32::from_be_bytes(payload.try_into().ok()?) < scope => {
            Some(used)
        }
        7 if payload.len() == 32 => Some(used),
        _ => None,
    }
}

fn scan_extended_formula_len(data: &[u8], scope: u32, level: u32) -> Option<usize> {
    if level > MAX_FORMULA_DEPTH {
        return None;
    }
    let (tag, payload, used) = node(data)?;
    match tag {
        2 | 3 => {
            let a = scan_extended_term_len(payload, scope)?;
            let b = scan_extended_term_len(&payload[a..], scope)?;
            if a + b != payload.len() {
                return None;
            }
        }
        4 if payload.is_empty() => {}
        5 => {
            let a = scan_extended_formula_len(payload, scope, level + 1)?;
            let b = scan_extended_formula_len(&payload[a..], scope, level + 1)?;
            if a + b != payload.len() {
                return None;
            }
        }
        6 => {
            if scan_extended_formula_len(payload, scope.checked_add(1)?, level + 1)?
                != payload.len()
            {
                return None;
            }
        }
        _ => return None,
    }
    Some(used)
}

fn scan_extended_formula(
    data: &[u8],
    scope: u32,
    level: u32,
    objects: &mut HashSet<[u8; 32]>,
) -> Option<usize> {
    if level > MAX_FORMULA_DEPTH {
        return None;
    }
    let (tag, payload, used) = node(data)?;
    match tag {
        2 | 3 => {
            let a = scan_extended_term(payload, scope, objects)?;
            let b = scan_extended_term(&payload[a..], scope, objects)?;
            if a + b != payload.len() {
                return None;
            }
        }
        4 if payload.is_empty() => {}
        5 => {
            let a = scan_extended_formula(payload, scope, level + 1, objects)?;
            let b = scan_extended_formula(&payload[a..], scope, level + 1, objects)?;
            if a + b != payload.len() {
                return None;
            }
        }
        6 => {
            let d = scope.checked_add(1)?;
            if scan_extended_formula(payload, d, level + 1, objects)? != payload.len() {
                return None;
            }
        }
        _ => return None,
    }
    Some(used)
}

fn encode_node(tag: u8, payload: &[u8]) -> Option<Vec<u8>> {
    let mut out = vec![tag];
    out.extend_from_slice(&u32::try_from(payload.len()).ok()?.to_be_bytes());
    out.extend_from_slice(payload);
    Some(out)
}

fn exact_unique(characterization: &[u8]) -> Option<Vec<u8>> {
    let y = encode_node(1, &0u32.to_be_bytes())?;
    let x = encode_node(1, &1u32.to_be_bytes())?;
    let mut equality_payload = y;
    equality_payload.extend(x);
    let equality = encode_node(3, &equality_payload)?;
    let mut implication_payload = characterization.to_vec();
    implication_payload.extend(equality);
    let uniqueness = encode_node(6, &encode_node(5, &implication_payload)?)?;
    let false_formula = encode_node(4, &[])?;
    let mut neg_uniqueness_payload = uniqueness;
    neg_uniqueness_payload.extend(false_formula.clone());
    let neg_uniqueness = encode_node(5, &neg_uniqueness_payload)?;
    let mut inner_payload = characterization.to_vec();
    inner_payload.extend(neg_uniqueness);
    let inner_implication = encode_node(5, &inner_payload)?;
    let mut conjunction_payload = inner_implication;
    conjunction_payload.extend(false_formula.clone());
    let conjunction = encode_node(5, &conjunction_payload)?;
    let mut neg_conjunction_payload = conjunction;
    neg_conjunction_payload.extend(false_formula.clone());
    let neg_conjunction = encode_node(5, &neg_conjunction_payload)?;
    let universal = encode_node(6, &neg_conjunction)?;
    let mut existential = universal;
    existential.extend(false_formula);
    encode_node(5, &existential)
}

fn parse_content_node(data: &[u8]) -> Option<(u8, Vec<(u8, [u8; 32])>, Vec<u8>, usize)> {
    let (tag, payload, used) = node(data)?;
    if tag != 0x30 && tag != 0x31 {
        return None;
    }
    let mut offset = 0;
    let count = take_u32(payload, &mut offset)? as usize;
    if count > 4096 || count > payload.len().saturating_sub(offset) / 33 {
        return None;
    }
    let mut dependencies = Vec::with_capacity(count);
    let mut previous: Option<[u8; 33]> = None;
    for _ in 0..count {
        let kind = *payload.get(offset)?;
        offset += 1;
        if kind != 1 && kind != 2 {
            return None;
        }
        let id = take_id(payload, &mut offset)?;
        let mut key = [0u8; 33];
        key[0] = kind;
        key[1..].copy_from_slice(&id);
        if previous.map_or(false, |p| p >= key) {
            return None;
        }
        previous = Some(key);
        dependencies.push((kind, id));
    }
    let formula = payload.get(offset..)?.to_vec();
    let scope = if tag == 0x30 { 0 } else { 1 };
    let mut objects = HashSet::new();
    if scan_extended_formula(&formula, scope, 1, &mut objects)? != formula.len() {
        return None;
    }
    let declared_objects: HashSet<_> = dependencies
        .iter()
        .filter_map(|(k, id)| (*k == 2).then_some(*id))
        .collect();
    if objects != declared_objects {
        return None;
    }
    Some((if tag == 0x30 { 1 } else { 2 }, dependencies, formula, used))
}

fn has_cycle(
    at: usize,
    entries: &[CorpusEntry],
    indexes: &HashMap<[u8; 32], usize>,
    states: &mut [u8],
) -> bool {
    if states[at] == 1 {
        return true;
    }
    if states[at] == 2 {
        return false;
    }
    states[at] = 1;
    for (_, id) in &entries[at].dependencies {
        if let Some(next) = indexes.get(id) {
            if has_cycle(*next, entries, indexes, states) {
                return true;
            }
        }
    }
    states[at] = 2;
    false
}

#[derive(PartialEq, Eq)]
struct FormulaContext<'a> {
    first: Option<&'a [u8]>,
    rest: Vec<&'a [u8]>,
}

impl<'a> FormulaContext<'a> {
    fn with_capacity(count: usize) -> Self {
        Self {
            first: None,
            rest: Vec::with_capacity(count.saturating_sub(1)),
        }
    }

    fn push(&mut self, formula: &'a [u8]) {
        if self.first.is_none() {
            self.first = Some(formula);
        } else {
            self.rest.push(formula);
        }
    }

    fn len(&self) -> usize {
        usize::from(self.first.is_some()) + self.rest.len()
    }

    fn is_empty(&self) -> bool {
        self.first.is_none()
    }

    fn get(&self, index: usize) -> Option<&'a [u8]> {
        if index == 0 { self.first } else { self.rest.get(index - 1).copied() }
    }

    fn iter(&self) -> impl Iterator<Item = &&'a [u8]> {
        self.first.iter().chain(self.rest.iter())
    }

    fn to_vec(&self) -> Vec<&'a [u8]> {
        self.iter().copied().collect()
    }

    fn matches(&self, formulas: &[&[u8]]) -> bool {
        self.len() == formulas.len()
            && self.iter().zip(formulas).all(|(left, right)| *left == *right)
    }
}

struct ExtendedJudgment<'a> {
    depth: u32,
    context: FormulaContext<'a>,
    conclusion: &'a [u8],
}

fn extended_term_parts(data: &[u8]) -> Option<(u8, &[u8], usize)> {
    let (tag, payload, used) = node(data)?;
    match tag {
        1 if payload.len() == 4 => Some((tag, payload, used)),
        7 if payload.len() == 32 => Some((tag, payload, used)),
        _ => None,
    }
}

fn lift_extended_term(data: &[u8], amount: u32, cutoff: u32) -> Option<Vec<u8>> {
    let (tag, payload, used) = extended_term_parts(data)?;
    if used != data.len() { return None; }
    if tag == 7 { return Some(data.to_vec()); }
    let index = u32::from_be_bytes(payload.try_into().ok()?);
    encode_node(1, &if index < cutoff { index } else { index.checked_add(amount)? }.to_be_bytes())
}

fn lift_extended_formula(data: &[u8], amount: u32, cutoff: u32) -> Option<Vec<u8>> {
    let (tag, payload, used) = node(data)?;
    if used != data.len() { return None; }
    match tag {
        2 | 3 => {
            let a_len = node(payload)?.2;
            let a = lift_extended_term(&payload[..a_len], amount, cutoff)?;
            let b = lift_extended_term(&payload[a_len..], amount, cutoff)?;
            let mut p = a; p.extend(b); encode_node(tag, &p)
        }
        4 if payload.is_empty() => encode_node(4, &[]),
        5 => {
            let a_len = node(payload)?.2;
            let a = lift_extended_formula(&payload[..a_len], amount, cutoff)?;
            let b = lift_extended_formula(&payload[a_len..], amount, cutoff)?;
            let mut p = a; p.extend(b); encode_node(5, &p)
        }
        6 => encode_node(6, &lift_extended_formula(payload, amount, cutoff.checked_add(1)?)?),
        _ => None,
    }
}

fn substitute_extended_term(data: &[u8], replacement: &[u8], binders: u32) -> Option<Vec<u8>> {
    let (tag, payload, used) = extended_term_parts(data)?;
    if used != data.len() { return None; }
    if tag == 7 { return Some(data.to_vec()); }
    let index = u32::from_be_bytes(payload.try_into().ok()?);
    if index == binders {
        lift_extended_term(replacement, binders, 0)
    } else {
        encode_node(1, &if index > binders { index - 1 } else { index }.to_be_bytes())
    }
}

fn substitute_extended_formula(data: &[u8], replacement: &[u8], binders: u32) -> Option<Vec<u8>> {
    let (tag, payload, used) = node(data)?;
    if used != data.len() { return None; }
    match tag {
        2 | 3 => {
            let a_len = node(payload)?.2;
            let a = substitute_extended_term(&payload[..a_len], replacement, binders)?;
            let b = substitute_extended_term(&payload[a_len..], replacement, binders)?;
            let mut p = a; p.extend(b); encode_node(tag, &p)
        }
        4 if payload.is_empty() => encode_node(4, &[]),
        5 => {
            let a_len = node(payload)?.2;
            let a = substitute_extended_formula(&payload[..a_len], replacement, binders)?;
            let b = substitute_extended_formula(&payload[a_len..], replacement, binders)?;
            let mut p = a; p.extend(b); encode_node(5, &p)
        }
        6 => encode_node(6, &substitute_extended_formula(payload, replacement, binders.checked_add(1)?)?),
        _ => None,
    }
}

fn extended_binary_formula(formula: &[u8], wanted: u8) -> Option<(&[u8], &[u8])> {
    let (tag, payload, used) = node(formula)?;
    if tag != wanted || used != formula.len() { return None; }
    let first = if wanted == 2 || wanted == 3 {
        node(payload)?.2
    } else {
        node(payload)?.2
    };
    Some((&payload[..first], &payload[first..]))
}

fn extended_forall_body(formula: &[u8]) -> Option<&[u8]> {
    let (tag, payload, used) = node(formula)?;
    (tag == 6 && used == formula.len()).then_some(payload)
}

fn same_extended_frame(a: &ExtendedJudgment<'_>, b: &ExtendedJudgment<'_>) -> bool {
    a.depth == b.depth && a.context == b.context
}

fn validate_primitive_rule<'a>(
    rule: u8,
    body: &'a [u8],
    at: &mut usize,
    judgment: &ExtendedJudgment<'a>,
    steps: &[ExtendedJudgment<'a>],
    declared_objects: &HashSet<[u8; 32]>,
) -> Option<()> {
    let prior = |index: u32| -> Option<&ExtendedJudgment<'a>> { steps.get(index as usize) };
    match rule {
        1 => {
            let index = take_u32(body, at)? as usize;
            if judgment.context.get(index) != Some(&judgment.conclusion) { return None; }
        }
        2 => {
            let premise = prior(take_u32(body, at)?)?;
            let insertion = take_u32(body, at)? as usize;
            let inserted_len = scan_extended_formula_len(body.get(*at..)?, judgment.depth, 1)?;
            let inserted = &body[*at..*at + inserted_len]; *at += inserted_len;
            let mut inserted_objects = HashSet::new();
            scan_extended_formula(&inserted, judgment.depth, 1, &mut inserted_objects)?;
            let mut expected = premise.context.to_vec();
            if insertion > expected.len() { return None; }
            expected.insert(insertion, inserted);
            if !inserted_objects.is_subset(declared_objects)
                || premise.depth != judgment.depth || premise.conclusion != judgment.conclusion
                || !judgment.context.matches(&expected) { return None; }
        }
        3 => {
            let premise = prior(take_u32(body, at)?)?;
            let index = take_u32(body, at)? as usize;
            let mut expected = judgment.context.to_vec();
            let duplicate = *expected.get(index)?; expected.insert(index + 1, duplicate);
            if premise.depth != judgment.depth || premise.conclusion != judgment.conclusion
                || !premise.context.matches(&expected) { return None; }
        }
        4 => {
            let premise = prior(take_u32(body, at)?)?;
            let index = take_u32(body, at)? as usize;
            let mut expected = premise.context.to_vec();
            if index.checked_add(1)? >= expected.len() { return None; }
            expected.swap(index, index + 1);
            if premise.depth != judgment.depth || premise.conclusion != judgment.conclusion
                || !judgment.context.matches(&expected) { return None; }
        }
        5 => {
            let premise = prior(take_u32(body, at)?)?;
            if !same_extended_frame(premise, judgment) || premise.conclusion != encode_node(4, &[])? { return None; }
        }
        6 => {
            let premise = prior(take_u32(body, at)?)?;
            let (antecedent, consequent) = extended_binary_formula(&judgment.conclusion, 5)?;
            let mut expected = judgment.context.to_vec(); expected.push(antecedent);
            if premise.depth != judgment.depth || !premise.context.matches(&expected)
                || premise.conclusion != consequent { return None; }
        }
        7 => {
            let major = prior(take_u32(body, at)?)?;
            let minor = prior(take_u32(body, at)?)?;
            let (antecedent, consequent) = extended_binary_formula(&major.conclusion, 5)?;
            if !same_extended_frame(major, judgment) || !same_extended_frame(minor, judgment)
                || minor.conclusion != antecedent || judgment.conclusion != consequent { return None; }
        }
        8 => {
            let premise = prior(take_u32(body, at)?)?;
            let (inner, outer_false) = extended_binary_formula(&premise.conclusion, 5)?;
            let (candidate, inner_false) = extended_binary_formula(&inner, 5)?;
            let falsity = encode_node(4, &[])?;
            if !same_extended_frame(premise, judgment) || outer_false != falsity
                || inner_false != falsity || candidate != judgment.conclusion { return None; }
        }
        9 => {
            let premise = prior(take_u32(body, at)?)?;
            let forall_body = extended_forall_body(&judgment.conclusion)?;
            let lifted: Option<Vec<_>> = judgment.context.iter()
                .map(|formula| lift_extended_formula(formula, 1, 0)).collect();
            let lifted = lifted?;
            if premise.depth != judgment.depth.checked_add(1)?
                || premise.context.len() != lifted.len()
                || !premise.context.iter().zip(&lifted).all(|(left, right)| *left == right.as_slice())
                || premise.conclusion != forall_body { return None; }
        }
        10 => {
            let premise = prior(take_u32(body, at)?)?;
            let mut term_objects = HashSet::new();
            let term_len = scan_extended_term(body.get(*at..)?, judgment.depth, &mut term_objects)?;
            let term = &body[*at..*at + term_len]; *at += term_len;
            let template = extended_forall_body(&premise.conclusion)?;
            if !term_objects.is_subset(declared_objects) || !same_extended_frame(premise, judgment)
                || substitute_extended_formula(&template, term, 0)? != judgment.conclusion { return None; }
        }
        11 => {
            let mut term_objects = HashSet::new();
            let term_len = scan_extended_term(body.get(*at..)?, judgment.depth, &mut term_objects)?;
            let term = &body[*at..*at + term_len]; *at += term_len;
            let mut pair = term.to_vec(); pair.extend_from_slice(term);
            if judgment.conclusion != encode_node(3, &pair)? || !term_objects.is_subset(declared_objects) { return None; }
        }
        12 => {
            let premise = prior(take_u32(body, at)?)?;
            let (left, right) = extended_binary_formula(&premise.conclusion, 3)?;
            let mut pair = right.to_vec(); pair.extend(left);
            if !same_extended_frame(premise, judgment) || judgment.conclusion != encode_node(3, &pair)? { return None; }
        }
        13 => {
            let left_premise = prior(take_u32(body, at)?)?;
            let right_premise = prior(take_u32(body, at)?)?;
            let (left, middle) = extended_binary_formula(&left_premise.conclusion, 3)?;
            let (middle2, right) = extended_binary_formula(&right_premise.conclusion, 3)?;
            let mut pair = left.to_vec(); pair.extend(right);
            if !same_extended_frame(left_premise, judgment) || !same_extended_frame(right_premise, judgment)
                || middle != middle2 || judgment.conclusion != encode_node(3, &pair)? { return None; }
        }
        14 => {
            let equality = prior(take_u32(body, at)?)?;
            let property = prior(take_u32(body, at)?)?;
            let template_len = scan_extended_formula_len(body.get(*at..)?, judgment.depth.checked_add(1)?, 1)?;
            let template = body[*at..*at + template_len].to_vec(); *at += template_len;
            let mut template_objects = HashSet::new();
            scan_extended_formula(&template, judgment.depth.checked_add(1)?, 1, &mut template_objects)?;
            let (left, right) = extended_binary_formula(&equality.conclusion, 3)?;
            if !template_objects.is_subset(declared_objects) || !same_extended_frame(equality, judgment)
                || !same_extended_frame(property, judgment)
                || property.conclusion != substitute_extended_formula(&template, &left, 0)?
                || judgment.conclusion != substitute_extended_formula(&template, &right, 0)? { return None; }
        }
        _ => return None,
    }
    Some(())
}

fn scan_extended_judgment(data: &[u8]) -> Option<JudgmentScan> {
    let mut offset = 0;
    let depth = take_u32(data, &mut offset)?;
    let count = take_u32(data, &mut offset)? as usize;
    if count > MAX_CONTEXT_SIZE {
        return None;
    }
    let mut first_end = offset;
    for index in 0..count {
        offset = offset.checked_add(scan_extended_formula_len(data.get(offset..)?, depth, 1)?)?;
        if offset > MAX_JUDGMENT_BYTES {
            return None;
        }
        if index == 0 {
            first_end = offset;
        }
    }
    offset = offset.checked_add(scan_extended_formula_len(data.get(offset..)?, depth, 1)?)?;
    Some(JudgmentScan { depth, count, first_end, used: offset })
}

fn borrow_extended_judgment<'a>(data: &'a [u8], scan: &JudgmentScan) -> Option<ExtendedJudgment<'a>> {
    let mut offset = 8;
    let mut context = FormulaContext::with_capacity(scan.count);
    if scan.count > 0 {
        context.push(data.get(offset..scan.first_end)?);
        offset = scan.first_end;
        for _ in 1..scan.count {
            let start = offset;
            offset = offset.checked_add(scan_extended_formula_len(data.get(offset..)?, scan.depth, 1)?)?;
            context.push(data.get(start..offset)?);
        }
    }
    Some(ExtendedJudgment {
        depth: scan.depth,
        context,
        conclusion: data.get(offset..scan.used)?,
    })
}

fn check_corpus_proof(
    proof: &[u8],
    entries: &[CorpusEntry],
    indexes: &HashMap<[u8; 32], usize>,
    accepted: &HashSet<[u8; 32]>,
) -> Option<Vec<u8>> {
    let (tag, payload, used) = node(proof)?;
    if tag != 0x32 || used != proof.len() || payload.first() != Some(&0x30) {
        return None;
    }
    let (_, dependencies, claim_formula, claim_used) = parse_content_node(payload)?;
    let claim_node = payload[..claim_used].to_vec();
    let declared_claims: HashSet<_> = dependencies
        .iter()
        .filter_map(|(k, id)| (*k == 1).then_some(*id))
        .collect();
    let declared_objects: HashSet<_> = dependencies
        .iter()
        .filter_map(|(k, id)| (*k == 2).then_some(*id))
        .collect();
    for (kind, id) in &dependencies {
        let dep = entries.get(*indexes.get(id)?)?;
        if dep.kind != *kind || !accepted.contains(id) {
            return None;
        }
    }
    let mut offset = claim_used;
    let count = take_u32(payload, &mut offset)?;
    if count == 0 || count > MAX_TAPE_LENGTH {
        return None;
    }
    let mut total = 0usize;
    let mut used_claims = HashSet::new();
    let mut objects = HashSet::new();
    let mut steps: Vec<ExtendedJudgment> = Vec::with_capacity(count as usize);
    for _ in 0..count {
        let (rule, body, n) = node(payload.get(offset..)?)?;
        offset += n;
        let scan = scan_extended_judgment(body)?;
        let prefix = scan.used;
        if prefix > MAX_JUDGMENT_BYTES {
            return None;
        }
        total = total.checked_add(prefix)?;
        if total > MAX_TAPE_JUDGMENT_BYTES {
            return None;
        }
        let judgment = borrow_extended_judgment(body, &scan)?;
        let mut at = prefix;
        objects.clear();
        for f in judgment
            .context
            .iter()
            .chain(std::iter::once(&judgment.conclusion))
        {
            if scan_extended_formula(f, judgment.depth, 1, &mut objects)? != f.len() {
                return None;
            }
        }
        if !objects.is_subset(&declared_objects) {
            return None;
        }
        match rule {
            1..=14 => validate_primitive_rule(rule, body, &mut at, &judgment, &steps, &declared_objects)?,
            24 => {
                if judgment.depth != 0 || !judgment.context.is_empty() {
                    return None;
                }
                let id = take_id(body, &mut at)?;
                if !declared_claims.contains(&id) || !accepted.contains(&id) {
                    return None;
                }
                let dep = entries.get(*indexes.get(&id)?)?;
                if dep.kind != 1 || judgment.conclusion != dep.formula {
                    return None;
                }
                used_claims.insert(id);
            }
            _ => return None,
        }
        if at != body.len() {
            return None;
        }
        steps.push(judgment);
    }
    let final_judgment = steps.last()?;
    if offset != payload.len()
        || final_judgment.depth != 0
        || !final_judgment.context.is_empty()
        || final_judgment.conclusion != claim_formula
        || used_claims != declared_claims
    {
        return None;
    }
    let mut claim_objects = HashSet::new();
    scan_extended_formula(&claim_formula, 0, 1, &mut claim_objects)?;
    if claim_objects != declared_objects {
        return None;
    }
    Some(claim_node)
}

fn check_corpus_input(data: &[u8]) -> Option<(Vec<u8>, Vec<u8>)> {
    if data.len() < 11
        || data.len() > MAX_PROOF_BYTES as usize
        || &data[..7] != b"WRCI\0\x01\x01"
        || u32::from_be_bytes(data[7..11].try_into().ok()?) as usize != data.len() - 11
    {
        return None;
    }
    let payload = &data[11..];
    let mut offset = 0;
    let count = take_u32(payload, &mut offset)? as usize;
    if count > 4096 || count > payload.len().saturating_sub(offset) / 37 {
        return None;
    }
    let mut entries = Vec::with_capacity(count);
    let mut indexes = HashMap::new();
    for _ in 0..count {
        let declared = take_id(payload, &mut offset)?;
        let (kind, dependencies, formula, used) = parse_content_node(payload.get(offset..)?)?;
        let content = payload[offset..offset + used].to_vec();
        offset += used;
        let evidence = if kind == 1 {
            let (_, _, n) = node(payload.get(offset..)?)?;
            let value = payload[offset..offset + n].to_vec();
            offset += n;
            Some(value)
        } else {
            None
        };
        if indexes.insert(declared, entries.len()).is_some() {
            return None;
        }
        entries.push(CorpusEntry {
            id: declared,
            kind,
            content,
            dependencies,
            formula,
            evidence,
        });
    }
    for entry in &entries {
        for (kind, id) in &entry.dependencies {
            let dep = entries.get(*indexes.get(id)?)?;
            if dep.kind != *kind {
                return None;
            }
        }
    }
    let mut states = vec![0; entries.len()];
    for at in 0..entries.len() {
        if has_cycle(at, &entries, &indexes, &mut states) {
            return None;
        }
    }
    for entry in &entries {
        let domain = if entry.kind == 1 {
            b"WRELA-CLAIM-ID-V1".as_slice()
        } else {
            b"WRELA-FORMAL-OBJECT-ID-V1".as_slice()
        };
        let calculated = sha256(&[domain, b"\0", entry.content.as_slice()].concat());
        if calculated != entry.id {
            return None;
        }
    }
    let certification_count = take_u32(payload, &mut offset)? as usize;
    if certification_count > 4096 {
        return None;
    }
    if certification_count > payload.len().saturating_sub(offset) / 64 {
        return None;
    }
    let mut certifications = HashMap::new();
    for _ in 0..certification_count {
        let oid = take_id(payload, &mut offset)?;
        let cid = take_id(payload, &mut offset)?;
        if certifications.insert(oid, cid).is_some() {
            return None;
        }
        let object = entries.get(*indexes.get(&oid)?)?;
        let claim = entries.get(*indexes.get(&cid)?)?;
        if object.kind != 2
            || claim.kind != 1
            || object.dependencies != claim.dependencies
            || claim.formula != exact_unique(&object.formula)?
        {
            return None;
        }
    }
    let names = take_u32(payload, &mut offset)? as usize;
    if names > 4096 {
        return None;
    }
    for _ in 0..names {
        let n = take_u32(payload, &mut offset)? as usize;
        let end = offset.checked_add(n)?;
        std::str::from_utf8(payload.get(offset..end)?).ok()?;
        offset = end;
        let kind = *payload.get(offset)?;
        offset += 1;
        let id = take_id(payload, &mut offset)?;
        if entries.get(*indexes.get(&id)?)?.kind != kind {
            return None;
        }
    }
    let mut accepted = HashSet::new();
    for entry in &entries {
        if entry
            .dependencies
            .iter()
            .any(|(_, id)| !accepted.contains(id))
        {
            return None;
        }
        if entry.kind == 1 {
            let evidence = entry.evidence.as_ref()?;
            let (tag, body, used) = node(evidence)?;
            if used != evidence.len() {
                return None;
            }
            if tag == 0x33 {
                if !entry.dependencies.is_empty() || check_proof(body)? != entry.formula.as_slice()
                {
                    return None;
                }
            } else if tag == 0x32 {
                if check_corpus_proof(evidence, &entries, &indexes, &accepted)? != entry.content {
                    return None;
                }
            } else {
                return None;
            }
        } else {
            let cid = certifications.get(&entry.id)?;
            if !accepted.contains(cid) {
                return None;
            }
            let claim = entries.get(*indexes.get(cid)?)?;
            if claim.kind != 1
                || entry.dependencies != claim.dependencies
                || claim.formula != exact_unique(&entry.formula)?
            {
                return None;
            }
        }
        accepted.insert(entry.id);
    }
    let candidate = payload.get(offset..)?.to_vec();
    let claim_node = check_corpus_proof(&candidate, &entries, &indexes, &accepted)?;
    Some((claim_node, candidate))
}

fn sha256(input: &[u8]) -> [u8; 32] {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
        0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
        0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
        0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
        0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
        0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
        0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
        0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
        0xc67178f2,
    ];
    let mut data = input.to_vec();
    let bit_len = (data.len() as u64) * 8;
    data.push(0x80);
    while data.len() % 64 != 56 {
        data.push(0);
    }
    data.extend_from_slice(&bit_len.to_be_bytes());
    let mut h = [
        0x6a09e667u32,
        0xbb67ae85,
        0x3c6ef372,
        0xa54ff53a,
        0x510e527f,
        0x9b05688c,
        0x1f83d9ab,
        0x5be0cd19,
    ];
    for chunk in data.chunks_exact(64) {
        let mut w = [0u32; 16];
        for i in 0..16 {
            w[i] = u32::from_be_bytes(chunk[i * 4..i * 4 + 4].try_into().unwrap());
        }
        let mut v = h;
        for i in 0..64 {
            let schedule = i & 15;
            if i >= 16 {
                let earlier = w[(i + 1) & 15];
                let later = w[(i + 14) & 15];
                let s0 = earlier.rotate_right(7) ^ earlier.rotate_right(18) ^ (earlier >> 3);
                let s1 = later.rotate_right(17) ^ later.rotate_right(19) ^ (later >> 10);
                w[schedule] = w[schedule]
                    .wrapping_add(s0)
                    .wrapping_add(w[(i + 9) & 15])
                    .wrapping_add(s1);
            }
            let s1 = v[4].rotate_right(6) ^ v[4].rotate_right(11) ^ v[4].rotate_right(25);
            let ch = (v[4] & v[5]) ^ (!v[4] & v[6]);
            let t1 = v[7]
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(K[i])
                .wrapping_add(w[schedule]);
            let s0 = v[0].rotate_right(2) ^ v[0].rotate_right(13) ^ v[0].rotate_right(22);
            let maj = (v[0] & v[1]) ^ (v[0] & v[2]) ^ (v[1] & v[2]);
            let t2 = s0.wrapping_add(maj);
            v = [
                t1.wrapping_add(t2),
                v[0],
                v[1],
                v[2],
                v[3].wrapping_add(t1),
                v[4],
                v[5],
                v[6],
            ];
        }
        for i in 0..8 {
            h[i] = h[i].wrapping_add(v[i]);
        }
    }
    let mut out = [0u8; 32];
    for i in 0..8 {
        out[i * 4..i * 4 + 4].copy_from_slice(&h[i].to_be_bytes());
    }
    out
}

fn identity(domain: &[u8], content: &[u8]) -> String {
    let mut input = Vec::with_capacity(domain.len() + 1 + content.len());
    input.extend_from_slice(domain);
    input.push(0);
    input.extend_from_slice(content);
    sha256(&input).iter().map(|b| format!("{b:02x}")).collect()
}

fn admission_leaf(claim: &[u8; 32], proof: &[u8; 32], request: &[u8]) -> [u8; 32] {
    let mut data = b"WRELA-CORPUS-ADMISSION-V1\0".to_vec();
    data.extend_from_slice(claim);
    data.extend_from_slice(proof);
    data.extend_from_slice(&sha256(&[b"WRELA-CORPUS-REQUEST-V1\0".as_slice(), request].concat()));
    let mut input = vec![0];
    input.extend(data);
    sha256(&input)
}

fn frontier_root(frontier: &[(u8, [u8; 32])]) -> [u8; 32] {
    if frontier.is_empty() {
        return sha256(&[]);
    }
    let mut root: Option<[u8; 32]> = None;
    for (_, node) in frontier {
        root = Some(match root {
            None => *node,
            Some(right) => {
                let mut input = vec![1];
                input.extend_from_slice(node);
                input.extend_from_slice(&right);
                sha256(&input)
            }
        });
    }
    root.unwrap()
}

fn read_corpus_state(path: &std::ffi::OsStr, expected: &str) -> Option<(u64, Vec<(u8, [u8; 32])>)> {
    let mut bytes = Vec::new();
    fs::File::open(path)
        .ok()?
        .take(2166)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.len() < 53 || bytes.len() > 2165 || &bytes[..7] != b"WRCS\0\x01\x01" {
        return None;
    }
    if u32::from_be_bytes(bytes[7..11].try_into().ok()?) as usize != bytes.len() - 11
        || bytes[11] != 1
    {
        return None;
    }
    let count = u64::from_be_bytes(bytes[12..20].try_into().ok()?);
    let frontier_count = bytes[52] as usize;
    if frontier_count != count.count_ones() as usize || bytes.len() != 53 + frontier_count * 33 {
        return None;
    }
    let mut frontier = Vec::with_capacity(frontier_count);
    let mut offset = 53;
    for _ in 0..frontier_count {
        let level = bytes[offset];
        let hash = bytes[offset + 1..offset + 33].try_into().ok()?;
        if level >= 64
            || count & (1u64 << level) == 0
            || frontier.last().is_some_and(|(prior, _)| *prior >= level)
        {
            return None;
        }
        frontier.push((level, hash));
        offset += 33;
    }
    let root = frontier_root(&frontier);
    let checkpoint = format!(
        "sha256:{}:{}",
        count,
        root.iter().map(|b| format!("{b:02x}")).collect::<String>()
    );
    if bytes[20..52] != root || checkpoint != expected {
        return None;
    }
    Some((count, frontier))
}

fn append_frontier(
    count: u64,
    frontier: &mut Vec<(u8, [u8; 32])>,
    mut carry: [u8; 32],
) -> Option<u64> {
    let next = count.checked_add(1)?;
    let mut level = 0u8;
    while count & (1u64 << level) != 0 {
        let (stored_level, left) = frontier.first().copied()?;
        if stored_level != level {
            return None;
        }
        frontier.remove(0);
        let mut input = vec![1];
        input.extend_from_slice(&left);
        input.extend_from_slice(&carry);
        carry = sha256(&input);
        level += 1;
    }
    frontier.insert(0, (level, carry));
    Some(next)
}

fn decode_hex_id(value: &str) -> Option<[u8; 32]> {
    fn nibble(byte: u8) -> Option<u8> {
        match byte {
            b'0'..=b'9' => Some(byte - b'0'),
            b'a'..=b'f' => Some(byte - b'a' + 10),
            b'A'..=b'F' => Some(byte - b'A' + 10),
            _ => None,
        }
    }
    let bytes = value.as_bytes();
    if bytes.len() != 64 {
        return None;
    }
    let mut out = [0u8; 32];
    for (i, byte) in out.iter_mut().enumerate() {
        *byte = nibble(bytes[i * 2])?.checked_mul(16)? + nibble(bytes[i * 2 + 1])?;
    }
    Some(out)
}
fn head_hex(value: &[u8; 32]) -> String { value.iter().map(|b|format!("{b:02x}")).collect() }

fn candidate_ids(bytes: &[u8]) -> Option<(String, String)> {
    if bytes.starts_with(b"WRPI") {
        return None;
    }
    if bytes.starts_with(b"WRCI") {
        let (claim, proof) = check_corpus_input(bytes)?;
        return Some((
            identity(b"WRELA-CLAIM-ID-V1", &claim),
            identity(b"WRELA-PROOF-ID-V1", &proof),
        ));
    }
    let claim = check_proof(bytes)?;
    Some((
        identity(b"WRELA-CLAIM-ID-V1", claim),
        identity(b"WRELA-PROOF-ID-V1", bytes),
    ))
}

fn decode_corpus_state_bytes(bytes: &[u8]) -> Option<(u64, Vec<(u8, [u8; 32])>)> {
    if bytes.len() < 53 || bytes.len() > 2165 || &bytes[..7] != b"WRCS\0\x01\x01" {
        return None;
    }
    if u32::from_be_bytes(bytes[7..11].try_into().ok()?) as usize != bytes.len() - 11
        || bytes[11] != 1
    {
        return None;
    }
    let count = u64::from_be_bytes(bytes[12..20].try_into().ok()?);
    let n = bytes[52] as usize;
    if n != count.count_ones() as usize || bytes.len() != 53 + n * 33 {
        return None;
    }
    let mut frontier = Vec::with_capacity(n);
    let mut offset = 53;
    for _ in 0..n {
        let level = bytes[offset];
        let digest = bytes[offset + 1..offset + 33].try_into().ok()?;
        if level >= 64
            || count & (1u64 << level) == 0
            || frontier.last().is_some_and(|(prior, _)| *prior >= level)
        {
            return None;
        }
        frontier.push((level, digest));
        offset += 33;
    }
    if bytes[20..52] != frontier_root(&frontier) {
        return None;
    }
    Some((count, frontier))
}

#[derive(Clone)]
struct JournalEntry {
    claim: [u8; 32],
    proof: [u8; 32],
    request: Vec<u8>,
}

fn store_checkpoint(count: u64, frontier: &[(u8, [u8; 32])]) -> String {
    format!(
        "sha256:{}:{}",
        count,
        frontier_root(frontier)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>()
    )
}
fn encode_store_state(count: u64, frontier: &[(u8, [u8; 32])]) -> Vec<u8> {
    let root = frontier_root(frontier);
    let mut payload = vec![1];
    payload.extend_from_slice(&count.to_be_bytes());
    payload.extend_from_slice(&root);
    payload.push(frontier.len() as u8);
    for (level, digest) in frontier {
        payload.push(*level);
        payload.extend_from_slice(digest);
    }
    let mut out = b"WRCS\0\x01\x01".to_vec();
    out.extend_from_slice(&(payload.len() as u32).to_be_bytes());
    out.extend(payload);
    out
}
fn journal_bytes(entries: &[JournalEntry]) -> Option<Vec<u8>> {
    let mut out = b"WRAJ\0\x01\x01".to_vec();
    out.extend_from_slice(&(entries.len() as u64).to_be_bytes());
    for e in entries {
        if e.request.len() > MAX_PROOF_BYTES as usize {
            return None;
        }
        let record_len = 68usize.checked_add(e.request.len())?;
        if out.len() > MAX_JOURNAL_BYTES.checked_sub(record_len)? {
            return None;
        }
        out.extend_from_slice(&e.claim);
        out.extend_from_slice(&e.proof);
        out.extend_from_slice(&(u32::try_from(e.request.len()).ok()?).to_be_bytes());
        out.extend_from_slice(&e.request);
    }
    Some(out)
}
fn parse_journal(data: &[u8]) -> Option<Vec<JournalEntry>> {
    if data.len() < 15 || data.len() > MAX_JOURNAL_BYTES || &data[..7] != b"WRAJ\0\x01\x01" {
        return None;
    }
    let count = u64::from_be_bytes(data[7..15].try_into().ok()?);
    if count > ((data.len() - 15) / 68) as u64 {
        return None;
    }
    let mut at = 15;
    let mut out = Vec::new();
    for _ in 0..count {
        let claim = data.get(at..at + 32)?.try_into().ok()?;
        at += 32;
        let proof = data.get(at..at + 32)?.try_into().ok()?;
        at += 32;
        let n = u32::from_be_bytes(data.get(at..at + 4)?.try_into().ok()?) as usize;
        at += 4;
        if n > MAX_PROOF_BYTES as usize {
            return None;
        }
        let request = data.get(at..at + n)?.to_vec();
        at += n;
        out.push(JournalEntry {
            claim,
            proof,
            request,
        });
    }
    if at != data.len() {
        return None;
    }
    Some(out)
}
fn open_regular_candidate(path: &std::path::Path) -> Option<fs::File> {
    let mut options = fs::OpenOptions::new();
    options.read(true);
    #[cfg(any(target_os = "linux", target_os = "android"))]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(0x0800 | 0x0002_0000);
    }
    #[cfg(any(
        target_os = "macos",
        target_os = "ios",
        target_os = "freebsd",
        target_os = "openbsd",
        target_os = "netbsd",
        target_os = "dragonfly"
    ))]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(0x0004 | 0x0100);
    }
    options.open(path).ok()
}

fn same_regular_file(before: &fs::Metadata, other: &fs::Metadata) -> bool {
    if !other.file_type().is_file() || before.len() != other.len() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if before.dev() != other.dev()
            || before.ino() != other.ino()
            || before.mode() != other.mode()
            || before.mtime() != other.mtime()
            || before.mtime_nsec() != other.mtime_nsec()
            || before.ctime() != other.ctime()
            || before.ctime_nsec() != other.ctime_nsec()
        {
            return false;
        }
    }
    true
}

fn read_regular_file(path: &std::path::Path, limit: u64) -> Option<Vec<u8>> {
    let before = fs::symlink_metadata(path).ok()?;
    if !before.file_type().is_file() || before.len() > limit {
        return None;
    }
    let mut file = open_regular_candidate(path)?;
    let opened = file.metadata().ok()?;
    if !same_regular_file(&before, &opened) {
        return None;
    }
    let mut bytes = Vec::new();
    (&mut file)
        .take(limit.checked_add(1)?)
        .read_to_end(&mut bytes)
        .ok()?;
    let after = file.metadata().ok()?;
    let after_path = fs::symlink_metadata(path).ok()?;
    if bytes.len() as u64 != before.len()
        || !same_regular_file(&before, &after)
        || !same_regular_file(&before, &after_path)
    {
        return None;
    }
    Some(bytes)
}

fn read_regular_range(
    path: &std::path::Path,
    offset: u64,
    length: usize,
    limit: u64,
) -> Option<Vec<u8>> {
    use std::io::{Read, Seek, SeekFrom};
    let before = fs::symlink_metadata(path).ok()?;
    let end = offset.checked_add(u64::try_from(length).ok()?)?;
    if !before.file_type().is_file() || before.len() > limit || end > before.len() {
        return None;
    }
    let mut file = open_regular_candidate(path)?;
    if !same_regular_file(&before, &file.metadata().ok()?) {
        return None;
    }
    file.seek(SeekFrom::Start(offset)).ok()?;
    let mut bytes = vec![0u8; length];
    file.read_exact(&mut bytes).ok()?;
    if !same_regular_file(&before, &file.metadata().ok()?)
        || !same_regular_file(&before, &fs::symlink_metadata(path).ok()?)
    {
        return None;
    }
    Some(bytes)
}

fn read_journal_file(path: &std::path::Path) -> Option<Vec<u8>> {
    read_regular_file(path, MAX_JOURNAL_BYTES as u64)
}

fn parse_canonical_u64_text(text: &str) -> Option<u64> {
    let bytes = text.as_bytes();
    if bytes.is_empty()
        || (bytes[0] == b'0' && bytes.len() != 1)
        || (bytes[0] != b'0' && !(b'1'..=b'9').contains(&bytes[0]))
        || bytes[1..].iter().any(|byte| !byte.is_ascii_digit())
    {
        return None;
    }
    text.parse().ok()
}

fn parse_canonical_u64(value: &std::ffi::OsStr) -> Option<u64> {
    parse_canonical_u64_text(value.to_str()?)
}

fn require_directory(path: &std::path::Path) -> Option<()> {
    fs::symlink_metadata(path)
        .ok()?
        .file_type()
        .is_dir()
        .then_some(())
}

fn is_current_checker_view(
    view: &std::path::Path,
    checker: &str,
    ordinal: u64,
    checkpoint: &str,
) -> Option<()> {
    let canonical_view = fs::canonicalize(view).ok()?;
    if canonical_view.file_name()?.to_str()? != checker {
        return None;
    }
    let generation = canonical_view.parent()?;
    let generation_name = generation.file_name()?.to_str()?;
    let digest = checkpoint.strip_prefix(&format!("sha256:{ordinal}:"))?;
    if digest.len() != 64
        || digest
            .bytes()
            .any(|byte| !byte.is_ascii_digit() && !(b'a'..=b'f').contains(&byte))
    {
        return None;
    }
    let base = format!("generation-{ordinal:020}-{digest}");
    let name_valid = generation_name == base
        || generation_name
            .strip_prefix(&(base + "-"))
            .is_some_and(|suffix| {
                suffix.len() == 16
                    && suffix
                        .bytes()
                        .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
            });
    if !name_valid {
        return None;
    }
    let root = generation.parent()?;
    let current = root.join("current");
    if !fs::symlink_metadata(&current).ok()?.file_type().is_symlink()
        || fs::canonicalize(current).ok()? != generation
    {
        return None;
    }
    Some(())
}
// The coordinator fsyncs every staged file and directory before atomic publication.
fn write_staged(path: &std::path::Path, data: &[u8]) -> Option<()> {
    use std::io::Write;
    let mut f = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .ok()?;
    f.write_all(data).ok()?;
    Some(())
}
fn materialize_prior_store(
    src: &std::path::Path,
    dst: &std::path::Path,
    entries: &[JournalEntry],
) -> Option<()> {
    fs::create_dir(dst).ok()?;
    for name in ["nodes", "proofs", "records", "requests"] {
        fs::create_dir(dst.join(name)).ok()?;
    }
    for id in accepted_from(entries)? {
        let content = read_regular_file(
            &src.join("nodes").join(head_hex(&id)),
            MAX_PROOF_BYTES,
        )?;
        let domain = if content.first() == Some(&0x31) {
            b"WRELA-FORMAL-OBJECT-ID-V1".as_slice()
        } else {
            b"WRELA-CLAIM-ID-V1".as_slice()
        };
        if sha256(&[domain, b"\0", content.as_slice()].concat()) != id {
            return None;
        }
        write_staged(&dst.join("nodes").join(head_hex(&id)), &content)?;
    }
    let mut proofs = HashSet::new();
    for entry in entries {
        if proofs.insert(entry.proof) {
            let proof = read_regular_file(
                &src.join("proofs").join(head_hex(&entry.proof)),
                MAX_PROOF_BYTES,
            )?;
            if sha256(&[b"WRELA-PROOF-ID-V1\0".as_slice(), proof.as_slice()].concat())
                != entry.proof
            {
                return None;
            }
            write_staged(&dst.join("proofs").join(head_hex(&entry.proof)), &proof)?;
        }
        persist_path(
            &dst.join("requests").join(head_hex(&entry.proof)),
            &entry.request,
            MAX_PROOF_BYTES,
        )?;
        if entry.request.starts_with(b"WRPF") {
            let (id, _, record) = reusable_bare(&entry.request)?;
            persist_record(
                &dst.join("records").join(head_hex(&id)),
                &id,
                &record,
            )?;
        }
    }
    Some(())
}
fn node_wrap(tag: u8, payload: &[u8]) -> Vec<u8> {
    let mut out = vec![tag];
    out.extend_from_slice(&(payload.len() as u32).to_be_bytes());
    out.extend_from_slice(payload);
    out
}
fn admitted_bare_claim(request: &[u8]) -> Option<&[u8]> {
    if request.len() < 11
        || request.len() > MAX_PROOF_BYTES as usize
        || &request[..7] != b"WRPF\0\x01\x01"
        || u32::from_be_bytes(request[7..11].try_into().ok()?) as usize != request.len() - 11
    {
        return None;
    }
    let payload = &request[11..];
    let (_, _, claim_len) = node(payload)?;
    let claim = &payload[..claim_len];
    let (_, used) = parse_formula(claim, 0, 1)?;
    if used != claim.len() || payload.len() < claim_len + 4 {
        return None;
    }
    let count = u32::from_be_bytes(payload[claim_len..claim_len + 4].try_into().ok()?);
    (count > 0 && count <= MAX_TAPE_LENGTH).then_some(claim)
}
fn reusable_bare_content(formula: &[u8]) -> ([u8; 32], Vec<u8>) {
    let mut p = 0u32.to_be_bytes().to_vec();
    p.extend_from_slice(formula);
    let content = node_wrap(0x30, &p);
    let id = sha256(&[b"WRELA-CLAIM-ID-V1\0".as_slice(), content.as_slice()].concat());
    (id, content)
}
fn reusable_bare(request: &[u8]) -> Option<([u8; 32], Vec<u8>, Vec<u8>)> {
    let formula = check_proof(request)?.to_vec();
    let (id, content) = reusable_bare_content(&formula);
    let evidence = node_wrap(0x33, request);
    let mut record = content.clone();
    record.extend(evidence);
    Some((id, content, record))
}
fn thin_ids(request: &[u8]) -> Option<([u8; 32], [u8; 32], Vec<u8>)> {
    let (tag, payload, used) = node(request)?;
    if tag != 0x32 || used != request.len() {
        return None;
    }
    let (_, _, _, claim_used) = parse_content_node(payload)?;
    let claim_node = payload[..claim_used].to_vec();
    Some((
        sha256(&[b"WRELA-CLAIM-ID-V1\0".as_slice(), claim_node.as_slice()].concat()),
        sha256(&[b"WRELA-PROOF-ID-V1\0".as_slice(), request].concat()),
        claim_node,
    ))
}
fn read_all(path: &std::path::Path, limit: u64) -> Option<Vec<u8>> {
    let mut b = Vec::new();
    fs::File::open(path)
        .ok()?
        .take(limit)
        .read_to_end(&mut b)
        .ok()?;
    Some(b)
}
fn read_candidate(path: &std::path::Path) -> Option<Vec<u8>> {
    let bytes = read_all(path, MAX_PROOF_BYTES + 1)?;
    (bytes.len() as u64 <= MAX_PROOF_BYTES).then_some(bytes)
}
fn accepted_from(entries: &[JournalEntry]) -> Option<HashSet<[u8; 32]>> {
    let mut accepted = HashSet::new();
    for e in entries {
        accepted.insert(e.claim);
        if e.request.starts_with(b"WRPF") {
            accepted.insert(reusable_bare(&e.request)?.0);
        } else {
            let claim = if e.request.starts_with(b"WRCI") { check_corpus_input(&e.request)?.0 } else { thin_ids(&e.request)?.2 };
            let (_, deps, _, _) = parse_content_node(&claim)?;
            for (_, id) in deps {
                accepted.insert(id);
            }
        }
    }
    Some(accepted)
}
fn validate_store(
    view: &std::path::Path,
    ordinal: u64,
) -> Option<(Vec<JournalEntry>, u64, Vec<(u8, [u8; 32])>, String)> {
    require_directory(view)?;
    require_directory(&view.join("nodes"))?;
    require_directory(&view.join("proofs"))?;
    let entries = parse_journal(&read_journal_file(&view.join("journal"))?)?;
    if entries.len() as u64 != ordinal {
        return None;
    }
    let state_bytes = read_regular_file(&view.join("state"), MAX_STATE_BYTES)?;
    let (count, state_frontier) = decode_corpus_state_bytes(&state_bytes)?;
    if count != ordinal {
        return None;
    }
    let mut frontier = Vec::new();
    let mut n = 0;
    for e in &entries {
        let leaf = admission_leaf(&e.claim, &e.proof, &e.request);
        n = append_frontier(n, &mut frontier, leaf)?;
    }
    if frontier != state_frontier {
        return None;
    }
    let cp = store_checkpoint(n, &frontier);
    if String::from_utf8(read_regular_file(
        &view.join("generation"),
        MAX_GENERATION_BYTES,
    )?)
    .ok()?
        != format!("{}:{}\n", ordinal, cp)
    {
        return None;
    }
    for e in &entries {
        let request_ids = if e.request.starts_with(b"WRPF") {
            let formula = check_proof(&e.request)?;
            (
                sha256(&[b"WRELA-CLAIM-ID-V1\0".as_slice(), formula].concat()),
                sha256(&[b"WRELA-PROOF-ID-V1\0".as_slice(), e.request.as_slice()].concat()),
            )
        } else if e.request.starts_with(b"WRCI") {
            let (claim, proof) = check_corpus_input(&e.request)?;
            (sha256(&[b"WRELA-CLAIM-ID-V1\0".as_slice(), claim.as_slice()].concat()), sha256(&[b"WRELA-PROOF-ID-V1\0".as_slice(), proof.as_slice()].concat()))
        } else {
            let (claim, proof, _) = thin_ids(&e.request)?;
            (claim, proof)
        };
        if request_ids != (e.claim, e.proof) {
            return None;
        }
        let node = read_regular_file(
            &view.join("nodes").join(
                e.claim
                    .iter()
                    .map(|b| format!("{b:02x}"))
                    .collect::<String>(),
            ),
            MAX_PROOF_BYTES,
        )?;
        if sha256(&[b"WRELA-CLAIM-ID-V1\0".as_slice(), node.as_slice()].concat()) != e.claim {
            return None;
        }
        let proof = read_regular_file(
            &view.join("proofs").join(
                e.proof
                    .iter()
                    .map(|b| format!("{b:02x}"))
                    .collect::<String>(),
            ),
            MAX_PROOF_BYTES,
        )?;
        if sha256(&[b"WRELA-PROOF-ID-V1\0".as_slice(), proof.as_slice()].concat()) != e.proof {
            return None;
        }
    }
    let accepted = accepted_from(&entries)?; let mut stored = HashSet::new();
    for item in fs::read_dir(view.join("nodes")).ok()? {
        let item=item.ok()?; if !item.file_type().ok()?.is_file(){return None;}
        let name=item.file_name(); let name=name.to_str()?; let id=decode_hex_id(name)?;
        if name != head_hex(&id) || !stored.insert(id) { return None; }
        let content=read_regular_file(&item.path(), MAX_PROOF_BYTES)?;
        let domain=if content.first()==Some(&0x31){b"WRELA-FORMAL-OBJECT-ID-V1".as_slice()}else{b"WRELA-CLAIM-ID-V1".as_slice()};
        if sha256(&[domain,b"\0",content.as_slice()].concat())!=id{return None;}
    }
    if stored != accepted { return None; }
    let expected_proofs: HashSet<_> = entries.iter().map(|e|e.proof).collect(); let mut stored_proofs=HashSet::new();
    for item in fs::read_dir(view.join("proofs")).ok()? { let item=item.ok()?;if !item.file_type().ok()?.is_file(){return None;}let name=item.file_name();let name=name.to_str()?;let id=decode_hex_id(name)?;if name!=head_hex(&id)||!stored_proofs.insert(id){return None;} }
    if stored_proofs != expected_proofs { return None; }
    Some((entries, n, frontier, cp))
}
fn persist_path(path: &std::path::Path, bytes: &[u8], limit: u64) -> Option<()> {
    match fs::symlink_metadata(path) {
        Ok(_) => {
            if read_regular_file(path, limit)? != bytes {
                return None;
            }
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => write_staged(path, bytes)?,
        Err(_) => return None,
    }
    Some(())
}
fn persist_record(path: &std::path::Path, id: &[u8; 32], bytes: &[u8]) -> Option<()> {
    match fs::symlink_metadata(path) {
        Ok(_) => {
            let existing = read_regular_file(path, MAX_JOURNAL_BYTES as u64)?;
            let (content_tag, _, content_used) = node(&existing)?;
            let (evidence_tag, proof, evidence_used) = node(existing.get(content_used..)?)?;
            if content_tag != 0x30
                || evidence_tag != 0x33
                || content_used.checked_add(evidence_used)? != existing.len()
            {
                return None;
            }
            let (existing_id, _, canonical) = reusable_bare(proof)?;
            if &existing_id != id || canonical != existing {
                return None;
            }
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => write_staged(path, bytes)?,
        Err(_) => return None,
    }
    Some(())
}
fn persist_file(dir: &std::path::Path, id: &[u8; 32], bytes: &[u8]) -> Option<()> {
    persist_path(&dir.join(head_hex(id)), bytes, MAX_PROOF_BYTES)
}
fn wrci_available(data: &[u8]) -> Option<(Vec<CorpusEntry>, HashMap<[u8; 32], [u8; 32]>)> {
    if data.len() < 11 || &data[..7] != b"WRCI\0\x01\x01" { return None; }
    let payload = &data[11..]; let mut offset = 0usize;
    let count = take_u32(payload, &mut offset)? as usize;
    let mut entries = Vec::with_capacity(count);
    for _ in 0..count {
        let id = take_id(payload, &mut offset)?;
        let (kind, dependencies, formula, used) = parse_content_node(payload.get(offset..)?)?;
        let content = payload.get(offset..offset + used)?.to_vec(); offset += used;
        if kind == 1 { let (_, _, n) = node(payload.get(offset..)?)?; offset += n; }
        entries.push(CorpusEntry { id, kind, content, dependencies, formula, evidence: None });
    }
    let n = take_u32(payload, &mut offset)? as usize; let mut certifications = HashMap::new();
    for _ in 0..n { certifications.insert(take_id(payload, &mut offset)?, take_id(payload, &mut offset)?); }
    Some((entries, certifications))
}
fn validate_candidate_store(
    view: &std::path::Path,
    request: &[u8],
    entries: &[JournalEntry],
) -> Option<([u8; 32], [u8; 32], Vec<u8>, Vec<u8>, Vec<([u8; 32], Vec<u8>)>, usize)> {
    if request.starts_with(b"WRPF") {
        let formula = check_proof(request)?.to_vec();
        return Some((
            sha256(&[b"WRELA-CLAIM-ID-V1\0".as_slice(), formula.as_slice()].concat()),
            sha256(&[b"WRELA-PROOF-ID-V1\0".as_slice(), request].concat()),
            formula,
            request.to_vec(),
            Vec::new(),
            0,
        ));
    }
    if request.starts_with(b"WRCI") {
        let (claim_node, proof_bytes) = check_corpus_input(request)?;
        let claim = sha256(&[b"WRELA-CLAIM-ID-V1\0".as_slice(), claim_node.as_slice()].concat());
        let proof = sha256(&[b"WRELA-PROOF-ID-V1\0".as_slice(), proof_bytes.as_slice()].concat());
        let (_, claim_dependencies, _, _) = parse_content_node(&claim_node)?;
        let required_objects: HashSet<_> = claim_dependencies
            .iter()
            .filter_map(|(kind, id)| (*kind == 2).then_some(*id))
            .collect();
        let accepted = accepted_from(entries)?; let (available, certifications) = wrci_available(request)?;
        let mut additions = Vec::new();
        for item in available {
            if item.kind == 1 {
                if !accepted.contains(&item.id) || read_regular_file(&view.join("nodes").join(item.id.iter().map(|b|format!("{b:02x}")).collect::<String>()), MAX_PROOF_BYTES)? != item.content { return None; }
            } else {
                let cert = certifications.get(&item.id)?;
                if !accepted.contains(cert) { return None; }
                if required_objects.contains(&item.id) {
                    additions.push((item.id, item.content));
                }
            }
        }
        return Some((claim, proof, claim_node, proof_bytes, additions, 0));
    }
    let (claim, proof, claim_node) = thin_ids(request)?;
    let (_, deps, _, _) = parse_content_node(&claim_node)?;
    let accepted_ids = accepted_from(entries)?;
    let mut corpus_entries = Vec::new();
    let mut indexes = HashMap::new();
    let mut accepted = HashSet::new();
    let mut reads = 0;
    for (kind, id) in deps {
        if !accepted_ids.contains(&id) {
            return None;
        }
        let content = read_regular_file(
            &view.join("nodes")
                .join(id.iter().map(|b| format!("{b:02x}")).collect::<String>()),
            MAX_PROOF_BYTES,
        )?;
        let (actual_kind, d, f, used) = parse_content_node(&content)?;
        let domain = if kind == 1 {
            b"WRELA-CLAIM-ID-V1".as_slice()
        } else {
            b"WRELA-FORMAL-OBJECT-ID-V1".as_slice()
        };
        if used != content.len()
            || actual_kind != kind
            || sha256(&[domain, b"\0", content.as_slice()].concat()) != id
        {
            return None;
        }
        indexes.insert(id, corpus_entries.len());
        corpus_entries.push(CorpusEntry {
            id,
            kind: actual_kind,
            content,
            dependencies: d,
            formula: f,
            evidence: None,
        });
        accepted.insert(id);
        reads += 1;
    }
    if check_corpus_proof(request, &corpus_entries, &indexes, &accepted)? != claim_node {
        return None;
    }
    Some((claim, proof, claim_node, request.to_vec(), Vec::new(), reads))
}
fn write_derived(
    view: &std::path::Path,
    entries: &[JournalEntry],
    frontier: &[(u8, [u8; 32])],
) -> Option<()> {
    for name in ["authorizations", "certifications", "indexes", "offsets", "tiles", "cache"] {
        fs::create_dir_all(view.join(name)).ok()?;
        write_staged(
            &view.join(name).join("root"),
            store_checkpoint(entries.len() as u64, frontier).as_bytes(),
        )?;
    }
    let leaves: Vec<[u8; 32]> = entries
        .iter()
        .map(|e| admission_leaf(&e.claim, &e.proof, &e.request))
        .collect();
    let tree = if leaves.is_empty() {
        None
    } else {
        Some(MerkleTree::build(&leaves)?)
    };
    if (tree.is_none() && !frontier.is_empty())
        || tree
            .as_ref()
            .is_some_and(|candidate| candidate.hash != frontier_root(frontier))
    {
        return None;
    }
    let mut authorizations = HashMap::new();
    let mut certifications = HashMap::new();
    let mut journal_offset = 15usize;
    for (index, entry) in entries.iter().enumerate() {
        let mut ids = vec![entry.claim];
        if entry.request.starts_with(b"WRPF") {
            ids.push(reusable_bare(&entry.request)?.0)
        } else {
            let claim = if entry.request.starts_with(b"WRCI") { check_corpus_input(&entry.request)?.0 } else { thin_ids(&entry.request)?.2 };
            let (_, deps, _, _) = parse_content_node(&claim)?;
            ids.extend(deps.into_iter().map(|(_, id)| id));
        }
        for id in ids {
            authorizations.insert(id, (index, journal_offset));
        }
        if entry.request.starts_with(b"WRCI") {
            let (_, certs) = wrci_available(&entry.request)?;
            certifications.extend(certs);
        }
        journal_offset = journal_offset.checked_add(68 + entry.request.len())?;
    }
    for (id, (index, offset)) in authorizations {
        let entry = entries.get(index)?;
        let mut text = format!(
            "{} {} {} {} {} {}\n",
            index,
            offset,
            head_hex(&entry.claim),
            head_hex(&entry.proof),
            entry.request.len(),
            head_hex(&sha256(&entry.request))
        );
        for (left, digest) in tree.as_ref()?.path(index)? {
            text.push_str(if left { "L " } else { "R " });
            text.push_str(&head_hex(&digest));
            text.push('\n');
        }
        write_staged(&view.join("indexes").join(head_hex(&id)), text.as_bytes())?;
        write_staged(
            &view.join("authorizations").join(head_hex(&id)),
            format!("{} {} {}\n", index, head_hex(&entry.claim), head_hex(&entry.proof))
                .as_bytes(),
        )?;
    }
    for (object, claim) in certifications {
        write_staged(
            &view.join("certifications").join(head_hex(&object)),
            format!("{}\n", head_hex(&claim)).as_bytes(),
        )?;
    }
    Some(())
}
struct MerkleTree {
    size: usize,
    hash: [u8; 32],
    left: Option<Box<MerkleTree>>,
    right: Option<Box<MerkleTree>>,
}
impl MerkleTree {
    fn build(leaves: &[[u8; 32]]) -> Option<Self> {
        if leaves.len() == 1 {
            return Some(Self {
                size: 1,
                hash: leaves[0],
                left: None,
                right: None,
            });
        }
        if leaves.is_empty() {
            return None;
        }
        let split = 1usize << (usize::BITS - 1 - (leaves.len() - 1).leading_zeros());
        let left = Box::new(Self::build(&leaves[..split])?);
        let right = Box::new(Self::build(&leaves[split..])?);
        let hash = sha256(&[b"\x01".as_slice(), &left.hash, &right.hash].concat());
        Some(Self {
            size: leaves.len(),
            hash,
            left: Some(left),
            right: Some(right),
        })
    }
    fn path(&self, index: usize) -> Option<Vec<(bool, [u8; 32])>> {
        if index >= self.size {
            return None;
        }
        if self.size == 1 {
            return Some(Vec::new());
        }
        let left = self.left.as_ref()?;
        let right = self.right.as_ref()?;
        if index < left.size {
            let mut path = left.path(index)?;
            path.push((false, right.hash));
            Some(path)
        } else {
            let mut path = right.path(index - left.size)?;
            path.push((true, left.hash));
            Some(path)
        }
    }
}
fn merkle_path_sides(count: u64, index: u64) -> Option<Vec<bool>> {
    if count == 0 || index >= count {
        return None;
    }
    if count == 1 {
        return Some(Vec::new());
    }
    let split = 1u64 << (63 - (count - 1).leading_zeros());
    if index < split {
        let mut path = merkle_path_sides(split, index)?;
        path.push(false);
        Some(path)
    } else {
        let mut path = merkle_path_sides(count - split, index - split)?;
        path.push(true);
        Some(path)
    }
}
fn auth_dependency(
    view: &std::path::Path,
    id: &[u8; 32],
    root: &[u8; 32],
    count: u64,
) -> Option<()> {
    let name = id.iter().map(|b| format!("{b:02x}")).collect::<String>();
    let text = String::from_utf8(read_regular_file(
        &view.join("indexes").join(name),
        MAX_INDEX_BYTES,
    )?)
    .ok()?;
    let body = text.strip_suffix('\n')?;
    if body.is_empty() || body.contains('\r') || body.split('\n').any(str::is_empty) {
        return None;
    }
    let mut lines = body.split('\n');
    let head: Vec<_> = lines.next()?.split(' ').collect();
    if head.len() != 6 {
        return None;
    }
    let leaf_index = parse_canonical_u64_text(head[0])?;
    let expected_sides = merkle_path_sides(count, leaf_index)?;
    let offset = parse_canonical_u64_text(head[1])?;
    let claim = decode_hex_id(head[2])?;
    let proof = decode_hex_id(head[3])?;
    if head[2] != head_hex(&claim) || head[3] != head_hex(&proof) {
        return None;
    }
    let request_len = usize::try_from(parse_canonical_u64_text(head[4])?).ok()?;
    let cached_request_hash = decode_hex_id(head[5])?;
    if head[5] != head_hex(&cached_request_hash) {
        return None;
    }
    let record_len = 68usize.checked_add(request_len)?;
    if request_len > MAX_PROOF_BYTES as usize
        || offset < 15
        || offset.checked_add(record_len as u64)? > MAX_JOURNAL_BYTES as u64
    {
        return None;
    }
    let record = read_regular_range(
        &view.join("journal"),
        offset,
        record_len,
        MAX_JOURNAL_BYTES as u64,
    )?;
    if record[..32] != claim || record[32..64] != proof
        || u32::from_be_bytes(record[64..68].try_into().ok()?) as usize != request_len
        || sha256(&record[68..]) != cached_request_hash
    {
        return None;
    }
    let mut digest = admission_leaf(&claim, &proof, &record[68..]);
    for (path_index, line) in lines.enumerate() {
        let p: Vec<_> = line.split(' ').collect();
        if p.len() != 2 {
            return None;
        }
        let sibling = decode_hex_id(p[1])?;
        if p[1] != head_hex(&sibling) || expected_sides.get(path_index).copied()? != (p[0] == "L") {
            return None;
        }
        digest = if p[0] == "L" {
            sha256(&[b"\x01".as_slice(), &sibling, &digest].concat())
        } else if p[0] == "R" {
            sha256(&[b"\x01".as_slice(), &digest, &sibling].concat())
        } else {
            return None;
        };
    }
    if expected_sides.len() != body.split('\n').count() - 1 {
        return None;
    }
    if &digest != root {
        return None;
    }
    if id == &claim {
        return Some(());
    }
    let node = read_regular_file(
        &view.join("nodes")
            .join(claim.iter().map(|b| format!("{b:02x}")).collect::<String>()),
        MAX_PROOF_BYTES,
    )?;
    if sha256(&[b"WRELA-CLAIM-ID-V1\0".as_slice(), node.as_slice()].concat()) != claim { return None; }
    if node.first() == Some(&0x30) {
        let (_, deps, _, _) = parse_content_node(&node)?;
        if deps.iter().any(|(_, d)| d == id) {
            return Some(());
        }
    }
    let admitted_request = &record[68..];
    let formula = admitted_bare_claim(admitted_request)?;
    if sha256(&[b"WRELA-CLAIM-ID-V1\0".as_slice(), formula].concat()) != claim
        || node != formula
    {
        return None;
    }
    let proof_bytes = read_regular_file(
        &view.join("proofs")
            .join(proof.iter().map(|b| format!("{b:02x}")).collect::<String>()),
        MAX_PROOF_BYTES,
    )?;
    if proof_bytes != admitted_request
        || sha256(&[b"WRELA-PROOF-ID-V1\0".as_slice(), proof_bytes.as_slice()].concat()) != proof
    {
        return None;
    }
    if reusable_bare_content(formula).0 == *id {
        return Some(());
    }
    None
}
fn validate_candidate_warm(
    view: &std::path::Path,
    request: &[u8],
    ordinal: u64,
    expected: &str,
) -> Option<([u8; 32], [u8; 32], usize)> {
    require_directory(view)?;
    require_directory(&view.join("indexes"))?;
    require_directory(&view.join("nodes"))?;
    require_directory(&view.join("proofs"))?;
    let state = read_regular_file(&view.join("state"), MAX_STATE_BYTES)?;
    let (count, frontier) = decode_corpus_state_bytes(&state)?;
    if count != ordinal {
        return None;
    }
    let cp = store_checkpoint(count, &frontier);
    if cp != expected {
        return None;
    }
    if String::from_utf8(read_regular_file(
        &view.join("generation"),
        MAX_GENERATION_BYTES,
    )?)
    .ok()?
        != format!("{}:{}\n", ordinal, cp)
    {
        return None;
    }
    if request.starts_with(b"WRPF") {
        let formula = check_proof(request)?;
        return Some((
            sha256(&[b"WRELA-CLAIM-ID-V1\0".as_slice(), formula].concat()),
            sha256(&[b"WRELA-PROOF-ID-V1\0".as_slice(), request].concat()),
            0,
        ));
    }
    let (claim, proof, claim_node) = thin_ids(request)?;
    let (_, deps, _, _) = parse_content_node(&claim_node)?;
    let root = frontier_root(&frontier);
    let mut entries = Vec::new();
    let mut indexes = HashMap::new();
    let mut accepted = HashSet::new();
    for (kind, id) in deps {
        auth_dependency(view, &id, &root, count)?;
        let content = read_regular_file(
            &view.join("nodes")
                .join(id.iter().map(|b| format!("{b:02x}")).collect::<String>()),
            MAX_PROOF_BYTES,
        )?;
        let (k, d, f, used) = parse_content_node(&content)?;
        let domain = if kind == 1 { b"WRELA-CLAIM-ID-V1".as_slice() } else { b"WRELA-FORMAL-OBJECT-ID-V1".as_slice() };
        if k != kind || used != content.len() || sha256(&[domain, b"\0", content.as_slice()].concat()) != id {
            return None;
        }
        indexes.insert(id, entries.len());
        entries.push(CorpusEntry {
            id,
            kind: k,
            content,
            dependencies: d,
            formula: f,
            evidence: None,
        });
        accepted.insert(id);
    }
    if check_corpus_proof(request, &entries, &indexes, &accepted)? != claim_node {
        return None;
    }
    Some((claim, proof, entries.len()))
}
fn prepare_store(
    prior: &std::path::Path,
    candidate: &std::path::Path,
    prior_cp: &str,
    next_cp: &str,
    dest: &std::path::Path,
    ordinal: u64,
) -> Option<String> {
    let prior_ordinal = ordinal.checked_sub(1)?;
    let (mut entries, count, mut frontier, cp) = validate_store(prior, prior_ordinal)?;
    if cp != prior_cp {
        return None;
    }
    let request = read_candidate(candidate)?;
    let (claim, proof, claim_node, proof_bytes, additions, _) = validate_candidate_store(prior, &request, &entries)?;
    let leaf = admission_leaf(&claim, &proof, &request);
    let next = append_frontier(count, &mut frontier, leaf)?;
    if next != ordinal || store_checkpoint(next, &frontier) != next_cp {
        return None;
    }
    materialize_prior_store(prior, dest, &entries)?;
    persist_file(&dest.join("nodes"), &claim, &claim_node)?;
    persist_file(&dest.join("proofs"), &proof, &proof_bytes)?;
    for (id, content) in additions { persist_file(&dest.join("nodes"), &id, &content)?; }
    persist_path(
        &dest.join("requests").join(head_hex(&proof)),
        &request,
        MAX_PROOF_BYTES,
    )?;
    if request.starts_with(b"WRPF") {
        let (id, content, record) = reusable_bare(&request)?;
        persist_file(&dest.join("nodes"), &id, &content)?;
        persist_record(
            &dest.join("records").join(head_hex(&id)),
            &id,
            &record,
        )?;
    }
    entries.push(JournalEntry {
        claim,
        proof,
        request,
    });
    write_staged(&dest.join("journal"), &journal_bytes(&entries)?)?;
    write_staged(&dest.join("state"), &encode_store_state(next, &frontier))?;
    write_staged(
        &dest.join("generation"),
        format!("{}:{}\n", next, next_cp).as_bytes(),
    )?;
    write_derived(dest, &entries, &frontier)?;
    Some(format!(
        "PREPARED claim={} proof={} checkpoint={} frontier={}\n",
        claim.iter().map(|b| format!("{b:02x}")).collect::<String>(),
        proof.iter().map(|b| format!("{b:02x}")).collect::<String>(),
        next_cp,
        encode_store_state(next, &frontier).iter().map(|b|format!("{b:02x}")).collect::<String>()
    ))
}
fn store_dispatch(args: &[std::ffi::OsString]) -> bool {
    if args.len() < 2 {
        return false;
    }
    let command = args[1].to_string_lossy();
    if !command.starts_with("--store-") {
        return false;
    }
    let result = (|| -> Option<String> {
        match command.as_ref() {
            "--store-init" if args.len() == 4 => {
                let view = std::path::Path::new(&args[2]);
                let ordinal = parse_canonical_u64(&args[3])?;
                if ordinal != 0 {
                    return None;
                }
                fs::create_dir(view).ok()?;
                for n in ["nodes", "proofs", "records", "requests"] {
                    fs::create_dir(view.join(n)).ok()?
                }
                let frontier = Vec::new();
                write_staged(&view.join("journal"), &journal_bytes(&[])?)?;
                write_staged(&view.join("state"), &encode_store_state(0, &frontier))?;
                let cp = store_checkpoint(0, &frontier);
                write_staged(&view.join("generation"), format!("0:{}\n", cp).as_bytes())?;
                write_derived(view, &[], &frontier)?;
                Some(cp + "\n")
            }
            "--store-validate" if args.len() == 4 => {
                let o = parse_canonical_u64(&args[3])?;
                Some(validate_store(std::path::Path::new(&args[2]), o)?.3 + "\n")
            }
            "--store-propose" if args.len() == 5 => {
                let view = std::path::Path::new(&args[2]);
                let (entries, count, mut frontier, cp) =
                    validate_store(view, entries_ordinal(view)?)?;
                if cp != args[4].to_string_lossy() {
                    return None;
                }
                let request = read_candidate(std::path::Path::new(&args[3]))?;
                let (claim, proof, _, _, _, _) = validate_candidate_store(view, &request, &entries)?;
                let next = append_frontier(count, &mut frontier, admission_leaf(&claim, &proof, &request))?;
                Some(format!(
                    "PROPOSE claim={} proof={} checkpoint={} frontier={}\n",
                    claim.iter().map(|b| format!("{b:02x}")).collect::<String>(),
                    proof.iter().map(|b| format!("{b:02x}")).collect::<String>(),
                    store_checkpoint(next, &frontier),
                    encode_store_state(next, &frontier).iter().map(|b|format!("{b:02x}")).collect::<String>()
                ))
            }
            "--store-prepare" if args.len() == 8 => prepare_store(
                std::path::Path::new(&args[2]),
                std::path::Path::new(&args[3]),
                &args[4].to_string_lossy(),
                &args[5].to_string_lossy(),
                std::path::Path::new(&args[6]),
                parse_canonical_u64(&args[7])?,
            ),
            "--store-warm" if args.len() == 6 => {
                let ordinal = parse_canonical_u64(&args[4])?;
                let view = std::path::Path::new(&args[2]);
                is_current_checker_view(view, "rust", ordinal, &args[5].to_string_lossy())?;
                let request = read_candidate(std::path::Path::new(&args[3]))?;
                let (claim, proof, reads) = validate_candidate_warm(view, &request, ordinal, &args[5].to_string_lossy())?;
                Some(format!("ACCEPT claim={} proof={} mode=warm dependency_reads={} proof_replays=0 corpus_nodes_loaded={}\n",claim.iter().map(|b|format!("{b:02x}")).collect::<String>(),proof.iter().map(|b|format!("{b:02x}")).collect::<String>(),reads,reads))
            }
            "--store-rebuild" | "--store-replay" if args.len() == 6 => {
                let ordinal = parse_canonical_u64(&args[4])?;
                reconstruct_store(
                    std::path::Path::new(&args[2]),
                    std::path::Path::new(&args[3]),
                    ordinal,
                    command == "--store-replay",
                    &args[5].to_string_lossy(),
                )
            }
            _ => None,
        }
    })();
    match result {
        Some(s) => print!("{}", s),
        None => reject(),
    }
    true
}
fn entries_ordinal(view: &std::path::Path) -> Option<u64> {
    Some(parse_journal(&read_journal_file(&view.join("journal"))?)?.len() as u64)
}
fn count_identities(view: &std::path::Path) -> Option<usize> {
    let count = |path: &std::path::Path| -> Option<usize> {
        let mut total = 0usize;
        for entry in fs::read_dir(path).ok()? {
            entry.ok()?;
            total = total.checked_add(1)?;
        }
        Some(total)
    };
    count(&view.join("nodes"))?.checked_add(count(&view.join("proofs"))?)
}
fn reconstruct_store(
    source: &std::path::Path,
    dest: &std::path::Path,
    ordinal: u64,
    replay: bool,
    expected_checkpoint: &str,
) -> Option<String> {
    require_directory(source)?;
    require_directory(&source.join("nodes"))?;
    require_directory(&source.join("proofs"))?;
    let source_entries = parse_journal(&read_journal_file(&source.join("journal"))?)?;
    if source_entries.len() as u64 != ordinal {
        return None;
    }
    fs::create_dir(dest).ok()?;
    for n in ["nodes", "proofs", "records", "requests"] {
        fs::create_dir(dest.join(n)).ok()?
    }
    let mut entries = Vec::new();
    let mut frontier = Vec::new();
    let mut count = 0;
    let mut loads = 0;
    for expected in source_entries {
        let (claim, proof, claim_node, proof_bytes, additions, reads) =
            validate_candidate_store(dest, &expected.request, &entries)?;
        if claim != expected.claim || proof != expected.proof {
            return None;
        }
        if read_regular_file(&source.join("nodes").join(head_hex(&claim)), MAX_PROOF_BYTES)? != claim_node
            || read_regular_file(&source.join("proofs").join(head_hex(&proof)), MAX_PROOF_BYTES)? != proof_bytes { return None; }
        for (id, content) in &additions { if read_regular_file(&source.join("nodes").join(head_hex(id)), MAX_PROOF_BYTES)? != *content { return None; } }
        persist_file(&dest.join("nodes"), &claim, &claim_node)?;
        persist_file(&dest.join("proofs"), &proof, &proof_bytes)?;
        for (id, content) in additions { persist_file(&dest.join("nodes"), &id, &content)?; }
        persist_path(
            &dest.join("requests").join(head_hex(&proof)),
            &expected.request,
            MAX_PROOF_BYTES,
        )?;
        if expected.request.starts_with(b"WRPF") {
            let (id, content, record) = reusable_bare(&expected.request)?;
            if read_regular_file(&source.join("nodes").join(head_hex(&id)), MAX_PROOF_BYTES)? != content { return None; }
            persist_file(&dest.join("nodes"), &id, &content)?;
            persist_record(
                &dest.join("records").join(head_hex(&id)),
                &id,
                &record,
            )?;
        }
        count = append_frontier(count, &mut frontier, admission_leaf(&claim, &proof, &expected.request))?;
        entries.push(expected);
        loads += reads.max(1);
    }
    let cp = store_checkpoint(count, &frontier);
    if cp != expected_checkpoint { return None; }
    write_staged(&dest.join("journal"), &journal_bytes(&entries)?)?;
    write_staged(&dest.join("state"), &encode_store_state(count, &frontier))?;
    write_staged(
        &dest.join("generation"),
        format!("{}:{}\n", count, cp).as_bytes(),
    )?;
    write_derived(dest, &entries, &frontier)?;
    let identities = count_identities(dest)?;
    Some(if replay {
        format!("REPLAYED admissions={} identities={} checkpoint={} mode=cold proof_replays={} corpus_nodes_loaded={}\n",count,identities,cp,count,loads)
    } else {
        format!("REBUILT checkpoint={} caches=discarded\n", cp)
    })
}

fn main() {
    let dispatch_args: Vec<_> = env::args_os().collect();
    if store_dispatch(&dispatch_args) {
        return;
    }
    let mut args = env::args_os();
    args.next();
    let Some(first) = args.next() else {
        reject();
    };
    if first == "--propose" {
        let Some(candidate_path) = args.next() else {
            reject();
        };
        let Some(state_path) = args.next() else {
            reject();
        };
        let Some(prior) = args.next() else {
            reject();
        };
        if args.next().is_some() {
            reject();
        }
        let mut candidate = Vec::new();
        fs::File::open(candidate_path)
            .unwrap_or_else(|_| reject())
            .take(MAX_PROOF_BYTES + 1)
            .read_to_end(&mut candidate)
            .unwrap_or_else(|_| reject());
        if candidate.len() as u64 > MAX_PROOF_BYTES {
            reject();
        }
        let prior = prior.to_str().unwrap_or_else(|| reject());
        let (count, mut frontier) =
            read_corpus_state(&state_path, prior).unwrap_or_else(|| reject());
        let (claim, proof) = candidate_ids(&candidate).unwrap_or_else(|| reject());
        let leaf = admission_leaf(
            &decode_hex_id(&claim).unwrap(),
            &decode_hex_id(&proof).unwrap(),
            &candidate,
        );
        let next_count = append_frontier(count, &mut frontier, leaf).unwrap_or_else(|| reject());
        let root = frontier_root(&frontier)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>();
        println!(
            "PROPOSE claim={} proof={} checkpoint=sha256:{}:{}",
            claim, proof, next_count, root
        );
        return;
    }
    let proof_path = first;
    if args.next().is_some() {
        reject();
    }
    let proof = fs::File::open(proof_path).unwrap_or_else(|_| reject());
    let mut bytes = Vec::new();
    proof
        .take(MAX_PROOF_BYTES + 1)
        .read_to_end(&mut bytes)
        .unwrap_or_else(|_| reject());
    if bytes.len() as u64 > MAX_PROOF_BYTES {
        reject();
    }
    if bytes.starts_with(b"WRFM") {
        if bytes != foundation_manifest() {
            reject();
        }
        println!(
            "FOUNDATION root={}",
            identity(b"WRELA-FOUNDATION-ROOT-V1", &bytes)
        );
        return;
    }
    if bytes.starts_with(b"WRPI") {
        reject();
    }
    if bytes.starts_with(b"WRCI") {
        let (claim, proof) = check_corpus_input(&bytes).unwrap_or_else(|| reject());
        println!(
            "ACCEPT claim={} proof={}",
            identity(b"WRELA-CLAIM-ID-V1", &claim),
            identity(b"WRELA-PROOF-ID-V1", &proof)
        );
        return;
    }
    let claim = check_proof(&bytes).unwrap_or_else(|| reject());
    println!(
        "ACCEPT claim={} proof={}",
        identity(b"WRELA-CLAIM-ID-V1", claim),
        identity(b"WRELA-PROOF-ID-V1", &bytes)
    );
}
