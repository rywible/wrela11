package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"io"
	"os"
)

const maxProofBytes = 1 << 20
const maxFormulaDepth = 64
const maxContextSize = 256
const maxTapeLength = 65536
const maxTapeJudgmentBytes = 512 << 10
const maxJudgmentBytes = 65536

func reject() {
	fmt.Println("REJECT")
	os.Exit(1)
}

func node(data []byte) (byte, []byte, int, bool) {
	if len(data) < 5 {
		return 0, nil, 0, false
	}
	n := uint64(binary.BigEndian.Uint32(data[1:5])) + 5
	if n > uint64(len(data)) {
		return 0, nil, 0, false
	}
	return data[0], data[5:n], int(n), true
}

type formulaTag byte

const (
	membershipFormula  formulaTag = 2
	equalityFormula    formulaTag = 3
	falsityFormula     formulaTag = 4
	implicationFormula formulaTag = 5
	universalFormula   formulaTag = 6
)

type formula struct {
	kind      formulaTag
	leftTerm  uint32
	rightTerm uint32
	left      *formula
	right     *formula
}

func parseTerm(data []byte, scope uint32) (uint32, int, bool) {
	tag, payload, used, ok := node(data)
	if !ok || tag != 1 || len(payload) != 4 {
		return 0, 0, false
	}
	index := binary.BigEndian.Uint32(payload)
	return index, used, index < scope
}

func parseFormula(data []byte, scope uint32, level int) (*formula, int, bool) {
	if level > maxFormulaDepth {
		return nil, 0, false
	}
	tag, payload, used, ok := node(data)
	if !ok {
		return nil, 0, false
	}
	kind := formulaTag(tag)
	switch kind {
	case membershipFormula, equalityFormula:
		a, an, aok := parseTerm(payload, scope)
		if !aok {
			return nil, 0, false
		}
		b, bn, bok := parseTerm(payload[an:], scope)
		if !bok || an+bn != len(payload) {
			return nil, 0, false
		}
		return &formula{kind: kind, leftTerm: a, rightTerm: b}, used, true
	case falsityFormula:
		if len(payload) != 0 {
			return nil, 0, false
		}
		return &formula{kind: falsityFormula}, used, true
	case implicationFormula:
		a, an, aok := parseFormula(payload, scope, level+1)
		if !aok {
			return nil, 0, false
		}
		b, bn, bok := parseFormula(payload[an:], scope, level+1)
		if !bok || an+bn != len(payload) {
			return nil, 0, false
		}
		return &formula{kind: implicationFormula, left: a, right: b}, used, true
	case universalFormula:
		if scope == ^uint32(0) {
			return nil, 0, false
		}
		body, n, found := parseFormula(payload, scope+1, level+1)
		if !found || n != len(payload) {
			return nil, 0, false
		}
		return &formula{kind: universalFormula, left: body}, used, true
	default:
		return nil, 0, false
	}
}

func scanTerm(data []byte, scope uint32) (int, bool) {
	tag, payload, used, ok := node(data)
	if !ok || tag != 1 || len(payload) != 4 {
		return 0, false
	}
	return used, binary.BigEndian.Uint32(payload) < scope
}

func scanFormula(data []byte, scope uint32, level int) (int, bool) {
	if level > maxFormulaDepth {
		return 0, false
	}
	tag, payload, used, ok := node(data)
	if !ok {
		return 0, false
	}
	switch formulaTag(tag) {
	case membershipFormula, equalityFormula:
		left, ok := scanTerm(payload, scope)
		if !ok {
			return 0, false
		}
		right, ok := scanTerm(payload[left:], scope)
		if !ok || left+right != len(payload) {
			return 0, false
		}
	case falsityFormula:
		if len(payload) != 0 {
			return 0, false
		}
	case implicationFormula:
		left, ok := scanFormula(payload, scope, level+1)
		if !ok {
			return 0, false
		}
		right, ok := scanFormula(payload[left:], scope, level+1)
		if !ok || left+right != len(payload) {
			return 0, false
		}
	case universalFormula:
		if scope == ^uint32(0) {
			return 0, false
		}
		body, ok := scanFormula(payload, scope+1, level+1)
		if !ok || body != len(payload) {
			return 0, false
		}
	default:
		return 0, false
	}
	return used, true
}

func sameFormula(a, b *formula) bool {
	if a == nil || b == nil || a.kind != b.kind {
		return a == b
	}
	switch a.kind {
	case membershipFormula, equalityFormula:
		return a.leftTerm == b.leftTerm && a.rightTerm == b.rightTerm
	case falsityFormula:
		return true
	case implicationFormula:
		return sameFormula(a.left, b.left) && sameFormula(a.right, b.right)
	case universalFormula:
		return sameFormula(a.left, b.left)
	}
	return false
}

type judgment struct {
	depth       uint32
	assumptions []*formula
	conclusion  *formula
}

func readU32(data []byte, offset *int) (uint32, bool) {
	if *offset > len(data)-4 {
		return 0, false
	}
	v := binary.BigEndian.Uint32(data[*offset : *offset+4])
	*offset += 4
	return v, true
}

func parseJudgment(data []byte) (*judgment, int, bool) {
	offset := 0
	depth, ok := readU32(data, &offset)
	if !ok {
		return nil, 0, false
	}
	count, ok := readU32(data, &offset)
	if !ok || count > maxContextSize {
		return nil, 0, false
	}
	context := make([]*formula, 0, count)
	for n := uint32(0); n < count; n++ {
		f, used, found := parseFormula(data[offset:], depth, 1)
		if !found {
			return nil, 0, false
		}
		offset += used
		context = append(context, f)
	}
	conclusion, used, found := parseFormula(data[offset:], depth, 1)
	if !found {
		return nil, 0, false
	}
	offset += used
	return &judgment{depth: depth, assumptions: context, conclusion: conclusion}, offset, true
}

func scanJudgment(data []byte) (int, bool) {
	offset := 0
	depth, ok := readU32(data, &offset)
	if !ok {
		return 0, false
	}
	count, ok := readU32(data, &offset)
	if !ok || count > maxContextSize {
		return 0, false
	}
	for n := uint32(0); n < count; n++ {
		used, found := scanFormula(data[offset:], depth, 1)
		if !found {
			return 0, false
		}
		offset += used
		if offset > maxJudgmentBytes {
			return 0, false
		}
	}
	used, found := scanFormula(data[offset:], depth, 1)
	if !found {
		return 0, false
	}
	return offset + used, true
}

func sameContext(a, b []*formula) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if !sameFormula(a[i], b[i]) {
			return false
		}
	}
	return true
}

func sameFrame(a, b *judgment) bool {
	return a.depth == b.depth && sameContext(a.assumptions, b.assumptions)
}

func liftTerm(index, amount, cutoff uint32) (uint32, bool) {
	if index < cutoff {
		return index, true
	}
	if index > ^uint32(0)-amount {
		return 0, false
	}
	return index + amount, true
}

func liftFormula(f *formula, amount, cutoff uint32) (*formula, bool) {
	switch f.kind {
	case membershipFormula, equalityFormula:
		a, ok := liftTerm(f.leftTerm, amount, cutoff)
		if !ok {
			return nil, false
		}
		b, ok := liftTerm(f.rightTerm, amount, cutoff)
		if !ok {
			return nil, false
		}
		return &formula{kind: f.kind, leftTerm: a, rightTerm: b}, true
	case falsityFormula:
		return &formula{kind: falsityFormula}, true
	case implicationFormula:
		a, ok := liftFormula(f.left, amount, cutoff)
		if !ok {
			return nil, false
		}
		b, ok := liftFormula(f.right, amount, cutoff)
		if !ok {
			return nil, false
		}
		return &formula{kind: implicationFormula, left: a, right: b}, true
	case universalFormula:
		if cutoff == ^uint32(0) {
			return nil, false
		}
		body, ok := liftFormula(f.left, amount, cutoff+1)
		return &formula{kind: universalFormula, left: body}, ok
	}
	return nil, false
}

func substituteTerm(index, replacement, binders uint32) (uint32, bool) {
	if index == binders {
		return liftTerm(replacement, binders, 0)
	}
	if index > binders {
		return index - 1, true
	}
	return index, true
}

func substituteFormula(f *formula, replacement, binders uint32) (*formula, bool) {
	switch f.kind {
	case membershipFormula, equalityFormula:
		a, ok := substituteTerm(f.leftTerm, replacement, binders)
		if !ok {
			return nil, false
		}
		b, ok := substituteTerm(f.rightTerm, replacement, binders)
		if !ok {
			return nil, false
		}
		return &formula{kind: f.kind, leftTerm: a, rightTerm: b}, true
	case falsityFormula:
		return &formula{kind: falsityFormula}, true
	case implicationFormula:
		a, ok := substituteFormula(f.left, replacement, binders)
		if !ok {
			return nil, false
		}
		b, ok := substituteFormula(f.right, replacement, binders)
		if !ok {
			return nil, false
		}
		return &formula{kind: implicationFormula, left: a, right: b}, true
	case universalFormula:
		if binders == ^uint32(0) {
			return nil, false
		}
		body, ok := substituteFormula(f.left, replacement, binders+1)
		return &formula{kind: universalFormula, left: body}, ok
	}
	return nil, false
}

func checkProof(data []byte) ([]byte, bool) {
	if len(data) < 11 || len(data) > 1<<20 || !bytes.Equal(data[:7], []byte{'W', 'R', 'P', 'F', 0, 1, 1}) {
		return nil, false
	}
	if uint64(binary.BigEndian.Uint32(data[7:11])) != uint64(len(data)-11) {
		return nil, false
	}
	payload := data[11:]
	_, _, claimN, ok := node(payload)
	if !ok || len(payload) < claimN+4 {
		return nil, false
	}
	claim := payload[:claimN]
	claimFormula, claimUsed, ok := parseFormula(claim, 0, 1)
	if !ok || claimUsed != len(claim) {
		return nil, false
	}
	count := binary.BigEndian.Uint32(payload[claimN : claimN+4])
	if count == 0 || count > maxTapeLength {
		return nil, false
	}
	rest := payload[claimN+4:]
	steps := make([]*judgment, 0, count)
	tapeJudgmentBytes := 0
	for i := uint32(0); i < count; i++ {
		rule, body, used, found := node(rest)
		if !found {
			return nil, false
		}
		rest = rest[used:]
		judgmentBytes, found := scanJudgment(body)
		if !found || judgmentBytes > maxJudgmentBytes {
			return nil, false
		}
		tapeJudgmentBytes += judgmentBytes
		if tapeJudgmentBytes > maxTapeJudgmentBytes {
			return nil, false
		}
		j, offset, found := parseJudgment(body)
		if !found || offset != judgmentBytes {
			return nil, false
		}
		readPrior := func() (*judgment, bool) {
			p, ok := readU32(body, &offset)
			if !ok || p >= i {
				return nil, false
			}
			return steps[p], true
		}
		switch rule {
		case 1:
			at, ok := readU32(body, &offset)
			if !ok || offset != len(body) || at >= uint32(len(j.assumptions)) || !sameFormula(j.assumptions[at], j.conclusion) {
				return nil, false
			}
		case 2:
			p, ok := readPrior()
			if !ok {
				return nil, false
			}
			at, ok := readU32(body, &offset)
			if !ok || at > uint32(len(p.assumptions)) {
				return nil, false
			}
			inserted, n, ok := parseFormula(body[offset:], j.depth, 1)
			if !ok {
				return nil, false
			}
			offset += n
			expected := append([]*formula{}, p.assumptions[:at]...)
			expected = append(expected, inserted)
			expected = append(expected, p.assumptions[at:]...)
			if offset != len(body) || p.depth != j.depth || !sameFormula(p.conclusion, j.conclusion) || !sameContext(expected, j.assumptions) {
				return nil, false
			}
		case 3:
			p, ok := readPrior()
			if !ok {
				return nil, false
			}
			at, ok := readU32(body, &offset)
			if !ok || at >= uint32(len(j.assumptions)) {
				return nil, false
			}
			expected := append([]*formula{}, j.assumptions[:at+1]...)
			expected = append(expected, j.assumptions[at])
			expected = append(expected, j.assumptions[at+1:]...)
			if offset != len(body) || p.depth != j.depth || !sameFormula(p.conclusion, j.conclusion) || !sameContext(p.assumptions, expected) {
				return nil, false
			}
		case 4:
			p, ok := readPrior()
			if !ok {
				return nil, false
			}
			at, ok := readU32(body, &offset)
			if !ok || at >= uint32(len(p.assumptions)) || uint64(at)+1 >= uint64(len(p.assumptions)) {
				return nil, false
			}
			expected := append([]*formula{}, p.assumptions...)
			expected[at], expected[at+1] = expected[at+1], expected[at]
			if offset != len(body) || p.depth != j.depth || !sameFormula(p.conclusion, j.conclusion) || !sameContext(expected, j.assumptions) {
				return nil, false
			}
		case 5:
			p, ok := readPrior()
			if !ok || offset != len(body) || !sameFrame(p, j) || p.conclusion.kind != falsityFormula {
				return nil, false
			}
		case 6:
			p, ok := readPrior()
			if !ok || j.conclusion.kind != implicationFormula {
				return nil, false
			}
			expected := append([]*formula{}, j.assumptions...)
			expected = append(expected, j.conclusion.left)
			if offset != len(body) || p.depth != j.depth || !sameContext(p.assumptions, expected) || !sameFormula(p.conclusion, j.conclusion.right) {
				return nil, false
			}
		case 7:
			major, ok := readPrior()
			if !ok {
				return nil, false
			}
			minor, ok := readPrior()
			if !ok || major.conclusion.kind != implicationFormula {
				return nil, false
			}
			if offset != len(body) || !sameFrame(major, j) || !sameFrame(minor, j) || !sameFormula(minor.conclusion, major.conclusion.left) || !sameFormula(j.conclusion, major.conclusion.right) {
				return nil, false
			}
		case 8:
			p, ok := readPrior()
			if !ok || p.conclusion.kind != implicationFormula || p.conclusion.right.kind != falsityFormula || p.conclusion.left.kind != implicationFormula || p.conclusion.left.right.kind != falsityFormula {
				return nil, false
			}
			if offset != len(body) || !sameFrame(p, j) || !sameFormula(p.conclusion.left.left, j.conclusion) {
				return nil, false
			}
		case 9:
			p, ok := readPrior()
			if !ok || j.conclusion.kind != universalFormula || j.depth == ^uint32(0) {
				return nil, false
			}
			expected := make([]*formula, 0, len(j.assumptions))
			for _, f := range j.assumptions {
				lifted, ok := liftFormula(f, 1, 0)
				if !ok {
					return nil, false
				}
				expected = append(expected, lifted)
			}
			if offset != len(body) || p.depth != j.depth+1 || !sameContext(p.assumptions, expected) || !sameFormula(p.conclusion, j.conclusion.left) {
				return nil, false
			}
		case 10:
			p, ok := readPrior()
			if !ok || p.conclusion.kind != universalFormula {
				return nil, false
			}
			term, n, ok := parseTerm(body[offset:], j.depth)
			if !ok {
				return nil, false
			}
			offset += n
			expected, ok := substituteFormula(p.conclusion.left, term, 0)
			if !ok || offset != len(body) || !sameFrame(p, j) || !sameFormula(expected, j.conclusion) {
				return nil, false
			}
		case 11:
			term, n, ok := parseTerm(body[offset:], j.depth)
			if !ok {
				return nil, false
			}
			offset += n
			if offset != len(body) || j.conclusion.kind != equalityFormula || j.conclusion.leftTerm != term || j.conclusion.rightTerm != term {
				return nil, false
			}
		case 12:
			p, ok := readPrior()
			if !ok || p.conclusion.kind != equalityFormula || j.conclusion.kind != equalityFormula {
				return nil, false
			}
			if offset != len(body) || !sameFrame(p, j) || j.conclusion.leftTerm != p.conclusion.rightTerm || j.conclusion.rightTerm != p.conclusion.leftTerm {
				return nil, false
			}
		case 13:
			a, ok := readPrior()
			if !ok {
				return nil, false
			}
			b, ok := readPrior()
			if !ok || a.conclusion.kind != equalityFormula || b.conclusion.kind != equalityFormula || j.conclusion.kind != equalityFormula {
				return nil, false
			}
			if offset != len(body) || !sameFrame(a, j) || !sameFrame(b, j) || a.conclusion.rightTerm != b.conclusion.leftTerm || j.conclusion.leftTerm != a.conclusion.leftTerm || j.conclusion.rightTerm != b.conclusion.rightTerm {
				return nil, false
			}
		case 14:
			eq, ok := readPrior()
			if !ok {
				return nil, false
			}
			property, ok := readPrior()
			if !ok || eq.conclusion.kind != equalityFormula || j.depth == ^uint32(0) {
				return nil, false
			}
			template, n, ok := parseFormula(body[offset:], j.depth+1, 1)
			if !ok {
				return nil, false
			}
			offset += n
			left, ok := substituteFormula(template, eq.conclusion.leftTerm, 0)
			if !ok {
				return nil, false
			}
			right, ok := substituteFormula(template, eq.conclusion.rightTerm, 0)
			if !ok {
				return nil, false
			}
			if offset != len(body) || !sameFrame(eq, j) || !sameFrame(property, j) || !sameFormula(property.conclusion, left) || !sameFormula(j.conclusion, right) {
				return nil, false
			}
		default:
			return nil, false
		}
		steps = append(steps, j)
	}
	last := steps[len(steps)-1]
	if len(rest) != 0 || last.depth != 0 || len(last.assumptions) != 0 || !sameFormula(last.conclusion, claimFormula) {
		return nil, false
	}
	return claim, true
}

func identity(domain string, content []byte) string {
	h := sha256.New()
	h.Write([]byte(domain))
	h.Write([]byte{0})
	h.Write(content)
	return fmt.Sprintf("%x", h.Sum(nil))
}

func main() {
	if len(os.Args) != 2 {
		reject()
	}
	proof, err := os.Open(os.Args[1])
	if err != nil {
		reject()
	}
	defer proof.Close()
	b, err := io.ReadAll(io.LimitReader(proof, maxProofBytes+1))
	if err != nil || len(b) > maxProofBytes {
		reject()
	}
	claim, ok := checkProof(b)
	if !ok {
		reject()
	}
	fmt.Printf("ACCEPT claim=%s proof=%s\n", identity("WRELA-CLAIM-ID-V1", claim), identity("WRELA-PROOF-ID-V1", b))
}
