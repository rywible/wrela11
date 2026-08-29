use std::{env, fs, io::Read, process};

const MAX_PROOF_BYTES: u64 = 1 << 20;
const MAX_FORMULA_DEPTH: u32 = 64;
const MAX_CONTEXT_SIZE: usize = 256;
const MAX_TAPE_LENGTH: u32 = 65_536;
const MAX_TAPE_JUDGMENT_BYTES: usize = 512 << 10;
const MAX_JUDGMENT_BYTES: usize = 65_536;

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

#[derive(Clone, Debug, PartialEq, Eq)]
struct Judgment {
    depth: u32,
    context: Vec<Formula>,
    conclusion: Formula,
}

struct Step {
    judgment: Judgment,
}

fn take_u32(data: &[u8], offset: &mut usize) -> Option<u32> {
    let end = offset.checked_add(4)?;
    let value = u32::from_be_bytes(data.get(*offset..end)?.try_into().ok()?);
    *offset = end;
    Some(value)
}

fn parse_judgment(data: &[u8]) -> Option<(Judgment, usize)> {
    let mut offset = 0;
    let depth = take_u32(data, &mut offset)?;
    let count = take_u32(data, &mut offset)? as usize;
    if count > MAX_CONTEXT_SIZE {
        return None;
    }
    let mut context = Vec::with_capacity(count);
    for _ in 0..count {
        let (formula, used) = parse_formula(&data[offset..], depth, 1)?;
        offset = offset.checked_add(used)?;
        context.push(formula);
    }
    let (conclusion, used) = parse_formula(&data[offset..], depth, 1)?;
    offset = offset.checked_add(used)?;
    Some((
        Judgment {
            depth,
            context,
            conclusion,
        },
        offset,
    ))
}

fn scan_judgment(data: &[u8]) -> Option<usize> {
    let mut offset = 0;
    let depth = take_u32(data, &mut offset)?;
    let count = take_u32(data, &mut offset)? as usize;
    if count > MAX_CONTEXT_SIZE {
        return None;
    }
    for _ in 0..count {
        offset = offset.checked_add(scan_formula(&data[offset..], depth, 1)?)?;
        if offset > MAX_JUDGMENT_BYTES {
            return None;
        }
    }
    offset = offset.checked_add(scan_formula(&data[offset..], depth, 1)?)?;
    Some(offset)
}

fn lifted_term(term: &Term, amount: u32, cutoff: u32) -> Option<Term> {
    if term.0 < cutoff {
        Some(term.clone())
    } else {
        Some(Term(term.0.checked_add(amount)?))
    }
}

fn lift(formula: &Formula, amount: u32, cutoff: u32) -> Option<Formula> {
    Some(match formula {
        Formula::Member(a, b) => Formula::Member(
            lifted_term(a, amount, cutoff)?,
            lifted_term(b, amount, cutoff)?,
        ),
        Formula::Equal(a, b) => Formula::Equal(
            lifted_term(a, amount, cutoff)?,
            lifted_term(b, amount, cutoff)?,
        ),
        Formula::False => Formula::False,
        Formula::Implies(a, b) => Formula::Implies(
            Box::new(lift(a, amount, cutoff)?),
            Box::new(lift(b, amount, cutoff)?),
        ),
        Formula::Forall(body) => {
            Formula::Forall(Box::new(lift(body, amount, cutoff.checked_add(1)?)?))
        }
    })
}

fn substitute_term(term: &Term, replacement: &Term, binders: u32) -> Option<Term> {
    if term.0 == binders {
        lifted_term(replacement, binders, 0)
    } else if term.0 > binders {
        Some(Term(term.0 - 1))
    } else {
        Some(term.clone())
    }
}

fn substitute(formula: &Formula, replacement: &Term, binders: u32) -> Option<Formula> {
    Some(match formula {
        Formula::Member(a, b) => Formula::Member(
            substitute_term(a, replacement, binders)?,
            substitute_term(b, replacement, binders)?,
        ),
        Formula::Equal(a, b) => Formula::Equal(
            substitute_term(a, replacement, binders)?,
            substitute_term(b, replacement, binders)?,
        ),
        Formula::False => Formula::False,
        Formula::Implies(a, b) => Formula::Implies(
            Box::new(substitute(a, replacement, binders)?),
            Box::new(substitute(b, replacement, binders)?),
        ),
        Formula::Forall(body) => Formula::Forall(Box::new(substitute(
            body,
            replacement,
            binders.checked_add(1)?,
        )?)),
    })
}

fn same_frame(a: &Judgment, b: &Judgment) -> bool {
    a.depth == b.depth && a.context == b.context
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
    let (claim_formula, claim_used) = parse_formula(claim, 0, 1)?;
    if claim_used != claim.len() || payload.len() < claim_len + 4 {
        return None;
    }
    let count = u32::from_be_bytes(payload[claim_len..claim_len + 4].try_into().ok()?);
    if count == 0 || count > MAX_TAPE_LENGTH {
        return None;
    }
    let mut rest = &payload[claim_len + 4..];
    let mut steps: Vec<Step> = Vec::with_capacity(count as usize);
    let mut tape_judgment_bytes = 0usize;
    for i in 0..count {
        let (rule, body, used) = node(rest)?;
        rest = &rest[used..];
        let judgment_bytes = scan_judgment(body)?;
        if judgment_bytes > MAX_JUDGMENT_BYTES {
            return None;
        }
        tape_judgment_bytes = tape_judgment_bytes.checked_add(judgment_bytes)?;
        if tape_judgment_bytes > MAX_TAPE_JUDGMENT_BYTES {
            return None;
        }
        let (judgment, mut offset) = parse_judgment(body)?;
        if offset != judgment_bytes {
            return None;
        }
        let prior = |index: u32| -> Option<&Judgment> {
            (index < i).then(|| &steps[index as usize].judgment)
        };
        match rule {
            1 => {
                let index = take_u32(body, &mut offset)? as usize;
                if offset != body.len() || judgment.context.get(index) != Some(&judgment.conclusion)
                {
                    return None;
                }
            }
            2 => {
                let p = prior(take_u32(body, &mut offset)?)?;
                let at = take_u32(body, &mut offset)? as usize;
                let (inserted, n) = parse_formula(&body[offset..], judgment.depth, 1)?;
                offset += n;
                let mut expected = p.context.clone();
                if at > expected.len() {
                    return None;
                }
                expected.insert(at, inserted);
                if offset != body.len()
                    || p.depth != judgment.depth
                    || p.conclusion != judgment.conclusion
                    || expected != judgment.context
                {
                    return None;
                }
            }
            3 => {
                let p = prior(take_u32(body, &mut offset)?)?;
                let at = take_u32(body, &mut offset)? as usize;
                let mut expected = judgment.context.clone();
                let duplicate = expected.get(at)?.clone();
                expected.insert(at + 1, duplicate);
                if offset != body.len()
                    || p.depth != judgment.depth
                    || p.conclusion != judgment.conclusion
                    || p.context != expected
                {
                    return None;
                }
            }
            4 => {
                let p = prior(take_u32(body, &mut offset)?)?;
                let at = take_u32(body, &mut offset)? as usize;
                let mut expected = p.context.clone();
                if at + 1 >= expected.len() {
                    return None;
                }
                expected.swap(at, at + 1);
                if offset != body.len()
                    || p.depth != judgment.depth
                    || p.conclusion != judgment.conclusion
                    || expected != judgment.context
                {
                    return None;
                }
            }
            5 => {
                let p = prior(take_u32(body, &mut offset)?)?;
                if offset != body.len()
                    || !same_frame(p, &judgment)
                    || p.conclusion != Formula::False
                {
                    return None;
                }
            }
            6 => {
                let p = prior(take_u32(body, &mut offset)?)?;
                let Formula::Implies(a, b) = &judgment.conclusion else {
                    return None;
                };
                let mut expected = judgment.context.clone();
                expected.push((**a).clone());
                if offset != body.len()
                    || p.depth != judgment.depth
                    || p.context != expected
                    || p.conclusion != **b
                {
                    return None;
                }
            }
            7 => {
                let major = prior(take_u32(body, &mut offset)?)?;
                let minor = prior(take_u32(body, &mut offset)?)?;
                let Formula::Implies(a, b) = &major.conclusion else {
                    return None;
                };
                if offset != body.len()
                    || !same_frame(major, &judgment)
                    || !same_frame(minor, &judgment)
                    || minor.conclusion != **a
                    || judgment.conclusion != **b
                {
                    return None;
                }
            }
            8 => {
                let p = prior(take_u32(body, &mut offset)?)?;
                let Formula::Implies(inner, f1) = &p.conclusion else {
                    return None;
                };
                let Formula::Implies(a, f2) = &**inner else {
                    return None;
                };
                if offset != body.len()
                    || !same_frame(p, &judgment)
                    || **f1 != Formula::False
                    || **f2 != Formula::False
                    || **a != judgment.conclusion
                {
                    return None;
                }
            }
            9 => {
                let p = prior(take_u32(body, &mut offset)?)?;
                let Formula::Forall(body_formula) = &judgment.conclusion else {
                    return None;
                };
                let lifted_context: Option<Vec<_>> =
                    judgment.context.iter().map(|f| lift(f, 1, 0)).collect();
                if offset != body.len()
                    || p.depth != judgment.depth.checked_add(1)?
                    || p.context != lifted_context?
                    || p.conclusion != **body_formula
                {
                    return None;
                }
            }
            10 => {
                let p = prior(take_u32(body, &mut offset)?)?;
                let (term, n) = parse_term(&body[offset..], judgment.depth)?;
                offset += n;
                let Formula::Forall(template) = &p.conclusion else {
                    return None;
                };
                if offset != body.len()
                    || !same_frame(p, &judgment)
                    || substitute(template, &term, 0)? != judgment.conclusion
                {
                    return None;
                }
            }
            11 => {
                let (term, n) = parse_term(&body[offset..], judgment.depth)?;
                offset += n;
                if offset != body.len() || judgment.conclusion != Formula::Equal(term.clone(), term)
                {
                    return None;
                }
            }
            12 => {
                let p = prior(take_u32(body, &mut offset)?)?;
                let Formula::Equal(a, b) = &p.conclusion else {
                    return None;
                };
                if offset != body.len()
                    || !same_frame(p, &judgment)
                    || judgment.conclusion != Formula::Equal(b.clone(), a.clone())
                {
                    return None;
                }
            }
            13 => {
                let left = prior(take_u32(body, &mut offset)?)?;
                let right = prior(take_u32(body, &mut offset)?)?;
                let Formula::Equal(a, b) = &left.conclusion else {
                    return None;
                };
                let Formula::Equal(b2, c) = &right.conclusion else {
                    return None;
                };
                if offset != body.len()
                    || !same_frame(left, &judgment)
                    || !same_frame(right, &judgment)
                    || b != b2
                    || judgment.conclusion != Formula::Equal(a.clone(), c.clone())
                {
                    return None;
                }
            }
            14 => {
                let equality = prior(take_u32(body, &mut offset)?)?;
                let property = prior(take_u32(body, &mut offset)?)?;
                let (template, n) =
                    parse_formula(&body[offset..], judgment.depth.checked_add(1)?, 1)?;
                offset += n;
                let Formula::Equal(a, b) = &equality.conclusion else {
                    return None;
                };
                if offset != body.len()
                    || !same_frame(equality, &judgment)
                    || !same_frame(property, &judgment)
                    || property.conclusion != substitute(&template, a, 0)?
                    || judgment.conclusion != substitute(&template, b, 0)?
                {
                    return None;
                }
            }
            15..=21 => {
                let expected = zf_axioms().get((rule - 15) as usize)?.clone();
                if offset != body.len()
                    || judgment.depth != 0
                    || !judgment.context.is_empty()
                    || judgment.conclusion != expected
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
                    || judgment.depth != 0
                    || !judgment.context.is_empty()
                    || judgment.conclusion != expected
                {
                    return None;
                }
            }
            _ => return None,
        }
        steps.push(Step { judgment });
    }
    let final_judgment = &steps.last()?.judgment;
    if !rest.is_empty()
        || final_judgment.depth != 0
        || !final_judgment.context.is_empty()
        || final_judgment.conclusion != claim_formula
    {
        return None;
    }
    Some(claim)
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
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes(chunk[i * 4..i * 4 + 4].try_into().unwrap());
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }
        let mut v = h;
        for i in 0..64 {
            let s1 = v[4].rotate_right(6) ^ v[4].rotate_right(11) ^ v[4].rotate_right(25);
            let ch = (v[4] & v[5]) ^ (!v[4] & v[6]);
            let t1 = v[7]
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(K[i])
                .wrapping_add(w[i]);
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

fn main() {
    let mut args = env::args_os();
    args.next();
    let Some(proof_path) = args.next() else {
        reject();
    };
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
    let claim = check_proof(&bytes).unwrap_or_else(|| reject());
    println!(
        "ACCEPT claim={} proof={}",
        identity(b"WRELA-CLAIM-ID-V1", claim),
        identity(b"WRELA-PROOF-ID-V1", &bytes)
    );
}
