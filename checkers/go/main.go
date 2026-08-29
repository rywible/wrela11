package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"io"
	"math/bits"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"syscall"
	"unicode/utf8"
)

const maxProofBytes = 1 << 20
const maxFormulaDepth = 64
const maxContextSize = 256
const maxTapeLength = 65536
const maxTapeJudgmentBytes = 512 << 10
const maxJudgmentBytes = 65536
const maxJournalBytes = 16 << 20
const maxStateBytes = 2165
const maxGenerationBytes = 128
const maxIndexBytes = 8 << 10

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

func mem(a, b uint32) *formula    { return &formula{kind: membershipFormula, leftTerm: a, rightTerm: b} }
func eq(a, b uint32) *formula     { return &formula{kind: equalityFormula, leftTerm: a, rightTerm: b} }
func imp(a, b *formula) *formula  { return &formula{kind: implicationFormula, left: a, right: b} }
func all(a *formula) *formula     { return &formula{kind: universalFormula, left: a} }
func neg(a *formula) *formula     { return imp(a, &formula{kind: falsityFormula}) }
func conj(a, b *formula) *formula { return neg(imp(a, neg(b))) }
func disj(a, b *formula) *formula { return imp(neg(a), b) }
func iff(a, b *formula) *formula  { return conj(imp(a, b), imp(b, a)) }
func exists(a *formula) *formula  { return neg(all(neg(a))) }

func zfAxioms() []*formula {
	ext := all(all(imp(all(iff(mem(0, 2), mem(0, 1))), eq(1, 0))))
	empty := exists(all(neg(mem(0, 1))))
	pair := all(all(exists(all(iff(mem(0, 1), disj(eq(0, 3), eq(0, 2)))))))
	union := all(exists(all(iff(mem(0, 1), exists(conj(mem(0, 3), mem(1, 0)))))))
	power := all(exists(all(iff(mem(0, 1), all(imp(mem(0, 1), mem(0, 3)))))))
	emptyMember := exists(conj(mem(0, 1), all(neg(mem(0, 1)))))
	successor := exists(conj(mem(0, 2), all(iff(mem(0, 1), disj(mem(0, 2), eq(0, 2))))))
	infinity := exists(conj(emptyMember, all(imp(mem(0, 1), successor))))
	foundation := all(imp(exists(mem(0, 1)), exists(conj(mem(0, 1), all(imp(mem(0, 2), neg(mem(0, 1))))))))
	return []*formula{ext, empty, pair, union, power, infinity, foundation}
}

func encodeNode(tag byte, p []byte) []byte {
	out := []byte{tag}
	n := make([]byte, 4)
	binary.BigEndian.PutUint32(n, uint32(len(p)))
	out = append(out, n...)
	return append(out, p...)
}
func encodeTerm(i uint32) []byte {
	p := make([]byte, 4)
	binary.BigEndian.PutUint32(p, i)
	return encodeNode(1, p)
}
func encodeFormula(f *formula) []byte {
	var p []byte
	switch f.kind {
	case membershipFormula, equalityFormula:
		p = append(encodeTerm(f.leftTerm), encodeTerm(f.rightTerm)...)
	case falsityFormula:
	case implicationFormula:
		p = append(encodeFormula(f.left), encodeFormula(f.right)...)
	case universalFormula:
		p = encodeFormula(f.left)
	}
	return encodeNode(byte(f.kind), p)
}
func foundationManifest() []byte {
	p := []byte{0, 1, 1, 1, 5, 2, 3, 4, 5, 6, 14}
	for i := byte(1); i <= 14; i++ {
		p = append(p, i)
	}
	ax := zfAxioms()
	p = append(p, byte(len(ax)))
	for i, a := range ax {
		p = append(p, byte(15+i))
		p = append(p, encodeFormula(a)...)
	}
	p = append(p, 2, 22, 23)
	out := []byte{'W', 'R', 'F', 'M', 0, 1, 1}
	n := make([]byte, 4)
	binary.BigEndian.PutUint32(n, uint32(len(p)))
	out = append(out, n...)
	return append(out, p...)
}

func instantiate(f *formula, slots []uint32, binders uint32) (*formula, bool) {
	r := func(i uint32) (uint32, bool) {
		if i < binders {
			return i, true
		}
		slot := i - binders
		if slot >= uint32(len(slots)) || slots[slot] > ^uint32(0)-binders {
			return 0, false
		}
		return slots[slot] + binders, true
	}
	switch f.kind {
	case membershipFormula, equalityFormula:
		a, ok := r(f.leftTerm)
		if !ok {
			return nil, false
		}
		b, ok := r(f.rightTerm)
		if !ok {
			return nil, false
		}
		return &formula{kind: f.kind, leftTerm: a, rightTerm: b}, true
	case falsityFormula:
		return &formula{kind: falsityFormula}, true
	case implicationFormula:
		a, ok := instantiate(f.left, slots, binders)
		if !ok {
			return nil, false
		}
		b, ok := instantiate(f.right, slots, binders)
		if !ok {
			return nil, false
		}
		return imp(a, b), true
	case universalFormula:
		if binders == ^uint32(0) {
			return nil, false
		}
		a, ok := instantiate(f.left, slots, binders+1)
		return all(a), ok
	}
	return nil, false
}
func universalClose(f *formula, n uint32) *formula {
	for ; n > 0; n-- {
		f = all(f)
	}
	return f
}
func separationInstance(t *formula, parameters uint32) (*formula, bool) {
	slots := []uint32{0}
	for i := uint32(0); i < parameters; i++ {
		slots = append(slots, i+3)
	}
	p, ok := instantiate(t, slots, 0)
	if !ok {
		return nil, false
	}
	return universalClose(all(exists(all(iff(mem(0, 1), conj(mem(0, 2), p))))), parameters), true
}
func replacementInstance(t *formula, parameters uint32) (*formula, bool) {
	xySlots := []uint32{0, 1}
	xzSlots := []uint32{0, 2}
	imageSlots := []uint32{1, 0}
	for i := uint32(0); i < parameters; i++ {
		xySlots = append(xySlots, i+3)
		xzSlots = append(xzSlots, i+4)
		imageSlots = append(imageSlots, i+4)
	}
	xy, ok := instantiate(t, xySlots, 0)
	if !ok {
		return nil, false
	}
	xz, ok := instantiate(t, xzSlots, 0)
	if !ok {
		return nil, false
	}
	unique := all(imp(xz, eq(0, 1)))
	functional := all(imp(mem(0, 1), exists(conj(xy, unique))))
	imagePhi, ok := instantiate(t, imageSlots, 0)
	if !ok {
		return nil, false
	}
	image := exists(conj(mem(0, 3), imagePhi))
	result := exists(all(iff(mem(0, 1), image)))
	return universalClose(all(imp(functional, result)), parameters), true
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
	extendedSteps := make([]*extendedJudgment, 0, count)
	tapeJudgmentBytes := 0
	for remaining := count; remaining > 0; remaining-- {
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
		extended := &extendedJudgment{depth: j.depth, conclusion: encodeFormula(j.conclusion)}
		for _, assumption := range j.assumptions {
			extended.context = append(extended.context, encodeFormula(assumption))
		}
		switch rule {
		case 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14:
			var valid bool
			offset, valid = validatePrimitiveRule(rule, body, offset, extended, extendedSteps, map[[32]byte]bool{})
			if !valid {
				return nil, false
			}
		case 15, 16, 17, 18, 19, 20, 21:
			expected := zfAxioms()[int(rule-15)]
			if offset != len(body) || j.depth != 0 || len(j.assumptions) != 0 || !sameFormula(j.conclusion, expected) {
				return nil, false
			}
		case 22, 23:
			parameters, ok := readU32(body, &offset)
			if !ok || parameters > 32 {
				return nil, false
			}
			extra := uint32(2)
			if rule == 22 {
				extra = 1
			}
			if parameters > ^uint32(0)-extra {
				return nil, false
			}
			template, n, ok := parseFormula(body[offset:], parameters+extra, 1)
			if !ok {
				return nil, false
			}
			offset += n
			var expected *formula
			if rule == 22 {
				expected, ok = separationInstance(template, parameters)
			} else {
				expected, ok = replacementInstance(template, parameters)
			}
			if !ok || offset != len(body) || j.depth != 0 || len(j.assumptions) != 0 || !sameFormula(j.conclusion, expected) {
				return nil, false
			}
		default:
			return nil, false
		}
		if offset != len(body) {
			return nil, false
		}
		extendedSteps = append(extendedSteps, extended)
		steps = append(steps, j)
	}
	last := steps[len(steps)-1]
	if len(rest) != 0 || last.depth != 0 || len(last.assumptions) != 0 || !sameFormula(last.conclusion, claimFormula) {
		return nil, false
	}
	return claim, true
}

type corpusRef struct {
	kind byte
	id   [32]byte
}
type corpusEntry struct {
	id                         [32]byte
	kind                       byte
	content, formula, evidence []byte
	dependencies               []corpusRef
}

func readID(data []byte, offset *int) ([32]byte, bool) {
	var id [32]byte
	if *offset > len(data)-32 {
		return id, false
	}
	copy(id[:], data[*offset:*offset+32])
	*offset += 32
	return id, true
}

func scanExtendedTerm(data []byte, scope uint32, objects map[[32]byte]bool) (int, bool) {
	tag, p, used, ok := node(data)
	if !ok {
		return 0, false
	}
	switch tag {
	case 1:
		if len(p) != 4 || binary.BigEndian.Uint32(p) >= scope {
			return 0, false
		}
	case 7:
		if len(p) != 32 {
			return 0, false
		}
		var id [32]byte
		copy(id[:], p)
		objects[id] = true
	default:
		return 0, false
	}
	return used, true
}

func scanExtendedTermLen(data []byte, scope uint32) (int, bool) {
	tag, p, used, ok := node(data)
	if !ok {
		return 0, false
	}
	if tag == 1 && len(p) == 4 && binary.BigEndian.Uint32(p) < scope {
		return used, true
	}
	if tag == 7 && len(p) == 32 {
		return used, true
	}
	return 0, false
}

func scanExtendedFormulaLen(data []byte, scope uint32, level int) (int, bool) {
	if level > maxFormulaDepth {
		return 0, false
	}
	tag, p, used, ok := node(data)
	if !ok {
		return 0, false
	}
	switch tag {
	case 2, 3:
		a, ok := scanExtendedTermLen(p, scope)
		if !ok {
			return 0, false
		}
		b, ok := scanExtendedTermLen(p[a:], scope)
		if !ok || a+b != len(p) {
			return 0, false
		}
	case 4:
		if len(p) != 0 {
			return 0, false
		}
	case 5:
		a, ok := scanExtendedFormulaLen(p, scope, level+1)
		if !ok {
			return 0, false
		}
		b, ok := scanExtendedFormulaLen(p[a:], scope, level+1)
		if !ok || a+b != len(p) {
			return 0, false
		}
	case 6:
		if scope == ^uint32(0) {
			return 0, false
		}
		n, ok := scanExtendedFormulaLen(p, scope+1, level+1)
		if !ok || n != len(p) {
			return 0, false
		}
	default:
		return 0, false
	}
	return used, true
}

func scanExtendedFormula(data []byte, scope uint32, level int, objects map[[32]byte]bool) (int, bool) {
	if level > maxFormulaDepth {
		return 0, false
	}
	tag, p, used, ok := node(data)
	if !ok {
		return 0, false
	}
	switch tag {
	case 2, 3:
		a, ok := scanExtendedTerm(p, scope, objects)
		if !ok {
			return 0, false
		}
		b, ok := scanExtendedTerm(p[a:], scope, objects)
		if !ok || a+b != len(p) {
			return 0, false
		}
	case 4:
		if len(p) != 0 {
			return 0, false
		}
	case 5:
		a, ok := scanExtendedFormula(p, scope, level+1, objects)
		if !ok {
			return 0, false
		}
		b, ok := scanExtendedFormula(p[a:], scope, level+1, objects)
		if !ok || a+b != len(p) {
			return 0, false
		}
	case 6:
		if scope == ^uint32(0) {
			return 0, false
		}
		n, ok := scanExtendedFormula(p, scope+1, level+1, objects)
		if !ok || n != len(p) {
			return 0, false
		}
	default:
		return 0, false
	}
	return used, true
}

func exactUnique(characterization []byte) ([]byte, bool) {
	v := func(i uint32) []byte { p := make([]byte, 4); binary.BigEndian.PutUint32(p, i); return encodeNode(1, p) }
	equality := encodeNode(3, append(v(0), v(1)...))
	uniqueness := encodeNode(6, encodeNode(5, append(append([]byte{}, characterization...), equality...)))
	f := encodeNode(4, nil)
	negUniqueness := encodeNode(5, append(uniqueness, f...))
	inner := encodeNode(5, append(append([]byte{}, characterization...), negUniqueness...))
	conjunction := encodeNode(5, append(inner, f...))
	negConjunction := encodeNode(5, append(conjunction, f...))
	universal := encodeNode(6, negConjunction)
	return encodeNode(5, append(universal, f...)), true
}

func parseContentNode(data []byte) (byte, []corpusRef, []byte, int, bool) {
	tag, p, used, ok := node(data)
	if !ok || (tag != 0x30 && tag != 0x31) {
		return 0, nil, nil, 0, false
	}
	offset := 0
	count, ok := readU32(p, &offset)
	if !ok || count > 4096 || uint64(count) > uint64(len(p)-offset)/33 {
		return 0, nil, nil, 0, false
	}
	deps := make([]corpusRef, 0, count)
	var previous [33]byte
	havePrevious := false
	for n := uint32(0); n < count; n++ {
		if offset >= len(p) {
			return 0, nil, nil, 0, false
		}
		kind := p[offset]
		offset++
		if kind != 1 && kind != 2 {
			return 0, nil, nil, 0, false
		}
		id, ok := readID(p, &offset)
		if !ok {
			return 0, nil, nil, 0, false
		}
		var key [33]byte
		key[0] = kind
		copy(key[1:], id[:])
		if havePrevious && bytes.Compare(previous[:], key[:]) >= 0 {
			return 0, nil, nil, 0, false
		}
		previous = key
		havePrevious = true
		deps = append(deps, corpusRef{kind, id})
	}
	formula := append([]byte{}, p[offset:]...)
	scope := uint32(0)
	kind := byte(1)
	if tag == 0x31 {
		scope = 1
		kind = 2
	}
	objects := map[[32]byte]bool{}
	n, ok := scanExtendedFormula(formula, scope, 1, objects)
	if !ok || n != len(formula) {
		return 0, nil, nil, 0, false
	}
	declared := map[[32]byte]bool{}
	for _, d := range deps {
		if d.kind == 2 {
			declared[d.id] = true
		}
	}
	if !sameIDSet(objects, declared) {
		return 0, nil, nil, 0, false
	}
	return kind, deps, formula, used, true
}

func sameIDSet(a, b map[[32]byte]bool) bool {
	if len(a) != len(b) {
		return false
	}
	for id := range a {
		if !b[id] {
			return false
		}
	}
	return true
}
func sameRefs(a, b []corpusRef) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

type extendedJudgment struct {
	depth      uint32
	context    [][]byte
	conclusion []byte
}

func cloneBytes(data []byte) []byte { return append([]byte{}, data...) }

func liftExtendedTerm(data []byte, amount, cutoff uint32) ([]byte, bool) {
	tag, p, used, ok := node(data)
	if !ok || used != len(data) {
		return nil, false
	}
	if tag == 7 && len(p) == 32 {
		return cloneBytes(data), true
	}
	if tag != 1 || len(p) != 4 {
		return nil, false
	}
	index := binary.BigEndian.Uint32(p)
	if index >= cutoff {
		if index > ^uint32(0)-amount {
			return nil, false
		}
		index += amount
	}
	out := make([]byte, 4)
	binary.BigEndian.PutUint32(out, index)
	return encodeNode(1, out), true
}

func liftExtendedFormula(data []byte, amount, cutoff uint32) ([]byte, bool) {
	tag, p, used, ok := node(data)
	if !ok || used != len(data) {
		return nil, false
	}
	switch tag {
	case 2, 3:
		_, _, first, ok := node(p)
		if !ok {
			return nil, false
		}
		a, ok := liftExtendedTerm(p[:first], amount, cutoff)
		if !ok {
			return nil, false
		}
		b, ok := liftExtendedTerm(p[first:], amount, cutoff)
		if !ok {
			return nil, false
		}
		return encodeNode(tag, append(a, b...)), true
	case 4:
		if len(p) != 0 {
			return nil, false
		}
		return encodeNode(4, nil), true
	case 5:
		_, _, first, ok := node(p)
		if !ok {
			return nil, false
		}
		a, ok := liftExtendedFormula(p[:first], amount, cutoff)
		if !ok {
			return nil, false
		}
		b, ok := liftExtendedFormula(p[first:], amount, cutoff)
		if !ok {
			return nil, false
		}
		return encodeNode(5, append(a, b...)), true
	case 6:
		if cutoff == ^uint32(0) {
			return nil, false
		}
		body, ok := liftExtendedFormula(p, amount, cutoff+1)
		if !ok {
			return nil, false
		}
		return encodeNode(6, body), true
	}
	return nil, false
}

func substituteExtendedTerm(data, replacement []byte, binders uint32) ([]byte, bool) {
	tag, p, used, ok := node(data)
	if !ok || used != len(data) {
		return nil, false
	}
	if tag == 7 && len(p) == 32 {
		return cloneBytes(data), true
	}
	if tag != 1 || len(p) != 4 {
		return nil, false
	}
	index := binary.BigEndian.Uint32(p)
	if index == binders {
		return liftExtendedTerm(replacement, binders, 0)
	}
	if index > binders {
		index--
	}
	out := make([]byte, 4)
	binary.BigEndian.PutUint32(out, index)
	return encodeNode(1, out), true
}

func substituteExtendedFormula(data, replacement []byte, binders uint32) ([]byte, bool) {
	tag, p, used, ok := node(data)
	if !ok || used != len(data) {
		return nil, false
	}
	switch tag {
	case 2, 3:
		_, _, first, ok := node(p)
		if !ok {
			return nil, false
		}
		a, ok := substituteExtendedTerm(p[:first], replacement, binders)
		if !ok {
			return nil, false
		}
		b, ok := substituteExtendedTerm(p[first:], replacement, binders)
		if !ok {
			return nil, false
		}
		return encodeNode(tag, append(a, b...)), true
	case 4:
		if len(p) != 0 {
			return nil, false
		}
		return encodeNode(4, nil), true
	case 5:
		_, _, first, ok := node(p)
		if !ok {
			return nil, false
		}
		a, ok := substituteExtendedFormula(p[:first], replacement, binders)
		if !ok {
			return nil, false
		}
		b, ok := substituteExtendedFormula(p[first:], replacement, binders)
		if !ok {
			return nil, false
		}
		return encodeNode(5, append(a, b...)), true
	case 6:
		if binders == ^uint32(0) {
			return nil, false
		}
		body, ok := substituteExtendedFormula(p, replacement, binders+1)
		if !ok {
			return nil, false
		}
		return encodeNode(6, body), true
	}
	return nil, false
}

func extendedBinaryFormula(formula []byte, wanted byte) ([]byte, []byte, bool) {
	tag, p, used, ok := node(formula)
	if !ok || tag != wanted || used != len(formula) {
		return nil, nil, false
	}
	_, _, first, ok := node(p)
	if !ok {
		return nil, nil, false
	}
	return cloneBytes(p[:first]), cloneBytes(p[first:]), true
}

func extendedForallBody(formula []byte) ([]byte, bool) {
	tag, p, used, ok := node(formula)
	if !ok || tag != 6 || used != len(formula) {
		return nil, false
	}
	return cloneBytes(p), true
}

func sameExtendedFrame(a, b *extendedJudgment) bool {
	if a.depth != b.depth || len(a.context) != len(b.context) {
		return false
	}
	for i := range a.context {
		if !bytes.Equal(a.context[i], b.context[i]) {
			return false
		}
	}
	return true
}

func scanExtendedJudgment(data []byte) (int, bool) {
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
		size, ok := scanExtendedFormulaLen(data[offset:], depth, 1)
		if !ok {
			return 0, false
		}
		offset += size
		if offset > maxJudgmentBytes {
			return 0, false
		}
	}
	size, ok := scanExtendedFormulaLen(data[offset:], depth, 1)
	if !ok {
		return 0, false
	}
	return offset + size, true
}

func parseExtendedJudgment(data []byte) (*extendedJudgment, int, bool) {
	offset := 0
	depth, ok := readU32(data, &offset)
	if !ok {
		return nil, 0, false
	}
	count, ok := readU32(data, &offset)
	if !ok || count > maxContextSize {
		return nil, 0, false
	}
	context := make([][]byte, 0, count)
	for n := uint32(0); n < count; n++ {
		size, ok := scanExtendedFormulaLen(data[offset:], depth, 1)
		if !ok {
			return nil, 0, false
		}
		context = append(context, append([]byte{}, data[offset:offset+size]...))
		offset += size
	}
	size, ok := scanExtendedFormulaLen(data[offset:], depth, 1)
	if !ok {
		return nil, 0, false
	}
	conclusion := append([]byte{}, data[offset:offset+size]...)
	offset += size
	return &extendedJudgment{depth, context, conclusion}, offset, true
}

func validatePrimitiveRule(rule byte, body []byte, at int, j *extendedJudgment, steps []*extendedJudgment, declaredObjects map[[32]byte]bool) (int, bool) {
	prior := func(index uint32) (*extendedJudgment, bool) {
		if uint64(index) >= uint64(len(steps)) {
			return nil, false
		}
		return steps[index], true
	}
	switch rule {
	case 1:
		index, ok := readU32(body, &at)
		if !ok || index >= uint32(len(j.context)) || !bytes.Equal(j.context[index], j.conclusion) {
			return 0, false
		}
	case 2:
		premiseIndex, ok := readU32(body, &at)
		if !ok {
			return 0, false
		}
		premise, ok := prior(premiseIndex)
		if !ok {
			return 0, false
		}
		insertion, ok := readU32(body, &at)
		if !ok || insertion > uint32(len(premise.context)) {
			return 0, false
		}
		size, ok := scanExtendedFormulaLen(body[at:], j.depth, 1)
		if !ok {
			return 0, false
		}
		inserted := cloneBytes(body[at : at+size])
		at += size
		insertedObjects := map[[32]byte]bool{}
		scanned, ok := scanExtendedFormula(inserted, j.depth, 1, insertedObjects)
		if !ok || scanned != len(inserted) {
			return 0, false
		}
		for id := range insertedObjects {
			if !declaredObjects[id] {
				return 0, false
			}
		}
		expected := make([][]byte, 0, len(premise.context)+1)
		expected = append(expected, premise.context[:insertion]...)
		expected = append(expected, inserted)
		expected = append(expected, premise.context[insertion:]...)
		if premise.depth != j.depth || !bytes.Equal(premise.conclusion, j.conclusion) || len(expected) != len(j.context) {
			return 0, false
		}
		for i := range expected {
			if !bytes.Equal(expected[i], j.context[i]) {
				return 0, false
			}
		}
	case 3:
		premiseIndex, ok := readU32(body, &at)
		if !ok {
			return 0, false
		}
		premise, ok := prior(premiseIndex)
		if !ok {
			return 0, false
		}
		index, ok := readU32(body, &at)
		if !ok || index >= uint32(len(j.context)) {
			return 0, false
		}
		expected := make([][]byte, 0, len(j.context)+1)
		expected = append(expected, j.context[:index+1]...)
		expected = append(expected, j.context[index])
		expected = append(expected, j.context[index+1:]...)
		if premise.depth != j.depth || !bytes.Equal(premise.conclusion, j.conclusion) || len(expected) != len(premise.context) {
			return 0, false
		}
		for i := range expected {
			if !bytes.Equal(expected[i], premise.context[i]) {
				return 0, false
			}
		}
	case 4:
		premiseIndex, ok := readU32(body, &at)
		if !ok {
			return 0, false
		}
		premise, ok := prior(premiseIndex)
		if !ok {
			return 0, false
		}
		index, ok := readU32(body, &at)
		if !ok || uint64(index)+1 >= uint64(len(premise.context)) {
			return 0, false
		}
		expected := append([][]byte{}, premise.context...)
		expected[index], expected[index+1] = expected[index+1], expected[index]
		if premise.depth != j.depth || !bytes.Equal(premise.conclusion, j.conclusion) || len(expected) != len(j.context) {
			return 0, false
		}
		for i := range expected {
			if !bytes.Equal(expected[i], j.context[i]) {
				return 0, false
			}
		}
	case 5:
		premiseIndex, ok := readU32(body, &at)
		if !ok {
			return 0, false
		}
		premise, ok := prior(premiseIndex)
		if !ok || !sameExtendedFrame(premise, j) || !bytes.Equal(premise.conclusion, encodeNode(4, nil)) {
			return 0, false
		}
	case 6:
		premiseIndex, ok := readU32(body, &at)
		if !ok {
			return 0, false
		}
		premise, ok := prior(premiseIndex)
		if !ok {
			return 0, false
		}
		antecedent, consequent, ok := extendedBinaryFormula(j.conclusion, 5)
		if !ok {
			return 0, false
		}
		if premise.depth != j.depth || len(premise.context) != len(j.context)+1 || !bytes.Equal(premise.conclusion, consequent) {
			return 0, false
		}
		for i := range j.context {
			if !bytes.Equal(premise.context[i], j.context[i]) {
				return 0, false
			}
		}
		if !bytes.Equal(premise.context[len(j.context)], antecedent) {
			return 0, false
		}
	case 7:
		majorIndex, ok := readU32(body, &at)
		if !ok {
			return 0, false
		}
		minorIndex, ok := readU32(body, &at)
		if !ok {
			return 0, false
		}
		major, ok := prior(majorIndex)
		if !ok {
			return 0, false
		}
		minor, ok := prior(minorIndex)
		if !ok {
			return 0, false
		}
		antecedent, consequent, ok := extendedBinaryFormula(major.conclusion, 5)
		if !ok || !sameExtendedFrame(major, j) || !sameExtendedFrame(minor, j) || !bytes.Equal(minor.conclusion, antecedent) || !bytes.Equal(j.conclusion, consequent) {
			return 0, false
		}
	case 8:
		premiseIndex, ok := readU32(body, &at)
		if !ok {
			return 0, false
		}
		premise, ok := prior(premiseIndex)
		if !ok {
			return 0, false
		}
		inner, outerFalse, ok := extendedBinaryFormula(premise.conclusion, 5)
		if !ok {
			return 0, false
		}
		candidate, innerFalse, ok := extendedBinaryFormula(inner, 5)
		if !ok {
			return 0, false
		}
		falsity := encodeNode(4, nil)
		if !sameExtendedFrame(premise, j) || !bytes.Equal(outerFalse, falsity) || !bytes.Equal(innerFalse, falsity) || !bytes.Equal(candidate, j.conclusion) {
			return 0, false
		}
	case 9:
		premiseIndex, ok := readU32(body, &at)
		if !ok {
			return 0, false
		}
		premise, ok := prior(premiseIndex)
		if !ok || j.depth == ^uint32(0) {
			return 0, false
		}
		forallBody, ok := extendedForallBody(j.conclusion)
		if !ok {
			return 0, false
		}
		if premise.depth != j.depth+1 || len(premise.context) != len(j.context) || !bytes.Equal(premise.conclusion, forallBody) {
			return 0, false
		}
		for i, formula := range j.context {
			lifted, ok := liftExtendedFormula(formula, 1, 0)
			if !ok || !bytes.Equal(lifted, premise.context[i]) {
				return 0, false
			}
		}
	case 10:
		premiseIndex, ok := readU32(body, &at)
		if !ok {
			return 0, false
		}
		premise, ok := prior(premiseIndex)
		if !ok {
			return 0, false
		}
		termObjects := map[[32]byte]bool{}
		size, ok := scanExtendedTerm(body[at:], j.depth, termObjects)
		if !ok {
			return 0, false
		}
		term := body[at : at+size]
		at += size
		for id := range termObjects {
			if !declaredObjects[id] {
				return 0, false
			}
		}
		template, ok := extendedForallBody(premise.conclusion)
		if !ok {
			return 0, false
		}
		result, ok := substituteExtendedFormula(template, term, 0)
		if !ok || !sameExtendedFrame(premise, j) || !bytes.Equal(result, j.conclusion) {
			return 0, false
		}
	case 11:
		termObjects := map[[32]byte]bool{}
		size, ok := scanExtendedTerm(body[at:], j.depth, termObjects)
		if !ok {
			return 0, false
		}
		term := body[at : at+size]
		at += size
		if !bytes.Equal(j.conclusion, encodeNode(3, append(append([]byte{}, term...), term...))) {
			return 0, false
		}
		for id := range termObjects {
			if !declaredObjects[id] {
				return 0, false
			}
		}
	case 12:
		premiseIndex, ok := readU32(body, &at)
		if !ok {
			return 0, false
		}
		premise, ok := prior(premiseIndex)
		if !ok {
			return 0, false
		}
		left, right, ok := extendedBinaryFormula(premise.conclusion, 3)
		if !ok || !sameExtendedFrame(premise, j) || !bytes.Equal(j.conclusion, encodeNode(3, append(right, left...))) {
			return 0, false
		}
	case 13:
		leftIndex, ok := readU32(body, &at)
		if !ok {
			return 0, false
		}
		rightIndex, ok := readU32(body, &at)
		if !ok {
			return 0, false
		}
		leftPremise, ok := prior(leftIndex)
		if !ok {
			return 0, false
		}
		rightPremise, ok := prior(rightIndex)
		if !ok {
			return 0, false
		}
		left, middle, ok := extendedBinaryFormula(leftPremise.conclusion, 3)
		if !ok {
			return 0, false
		}
		middle2, right, ok := extendedBinaryFormula(rightPremise.conclusion, 3)
		if !ok || !sameExtendedFrame(leftPremise, j) || !sameExtendedFrame(rightPremise, j) || !bytes.Equal(middle, middle2) || !bytes.Equal(j.conclusion, encodeNode(3, append(left, right...))) {
			return 0, false
		}
	case 14:
		equalityIndex, ok := readU32(body, &at)
		if !ok {
			return 0, false
		}
		propertyIndex, ok := readU32(body, &at)
		if !ok {
			return 0, false
		}
		equality, ok := prior(equalityIndex)
		if !ok {
			return 0, false
		}
		property, ok := prior(propertyIndex)
		if !ok || j.depth == ^uint32(0) {
			return 0, false
		}
		templateSize, ok := scanExtendedFormulaLen(body[at:], j.depth+1, 1)
		if !ok {
			return 0, false
		}
		template := body[at : at+templateSize]
		at += templateSize
		templateObjects := map[[32]byte]bool{}
		scanned, ok := scanExtendedFormula(template, j.depth+1, 1, templateObjects)
		if !ok || scanned != len(template) {
			return 0, false
		}
		for id := range templateObjects {
			if !declaredObjects[id] {
				return 0, false
			}
		}
		left, right, ok := extendedBinaryFormula(equality.conclusion, 3)
		if !ok {
			return 0, false
		}
		before, ok := substituteExtendedFormula(template, left, 0)
		if !ok {
			return 0, false
		}
		after, ok := substituteExtendedFormula(template, right, 0)
		if !ok || !sameExtendedFrame(equality, j) || !sameExtendedFrame(property, j) || !bytes.Equal(property.conclusion, before) || !bytes.Equal(j.conclusion, after) {
			return 0, false
		}
	default:
		return 0, false
	}
	return at, true
}

func checkCorpusProof(proof []byte, entries []corpusEntry, indexes map[[32]byte]int, accepted map[[32]byte]bool) ([]byte, bool) {
	tag, p, used, ok := node(proof)
	if !ok || tag != 0x32 || used != len(proof) || len(p) == 0 || p[0] != 0x30 {
		return nil, false
	}
	_, deps, claimFormula, claimUsed, ok := parseContentNode(p)
	if !ok {
		return nil, false
	}
	claimNode := append([]byte{}, p[:claimUsed]...)
	declaredClaims, declaredObjects := map[[32]byte]bool{}, map[[32]byte]bool{}
	for _, d := range deps {
		at, found := indexes[d.id]
		if !found || entries[at].kind != d.kind || !accepted[d.id] {
			return nil, false
		}
		if d.kind == 1 {
			declaredClaims[d.id] = true
		} else {
			declaredObjects[d.id] = true
		}
	}
	offset := claimUsed
	count, ok := readU32(p, &offset)
	if !ok || count == 0 || count > maxTapeLength {
		return nil, false
	}
	total := 0
	usedClaims := map[[32]byte]bool{}
	steps := make([]*extendedJudgment, 0, count)
	for n := uint32(0); n < count; n++ {
		rule, body, stepUsed, ok := node(p[offset:])
		if !ok {
			return nil, false
		}
		offset += stepUsed
		prefix, ok := scanExtendedJudgment(body)
		if !ok || prefix > maxJudgmentBytes {
			return nil, false
		}
		if total > maxTapeJudgmentBytes-prefix {
			return nil, false
		}
		total += prefix
		j, at, ok := parseExtendedJudgment(body)
		if !ok || at != prefix {
			return nil, false
		}
		objects := map[[32]byte]bool{}
		for _, f := range append(append([][]byte{}, j.context...), j.conclusion) {
			size, ok := scanExtendedFormula(f, j.depth, 1, objects)
			if !ok || size != len(f) {
				return nil, false
			}
		}
		for id := range objects {
			if !declaredObjects[id] {
				return nil, false
			}
		}
		switch rule {
		case 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14:
			var valid bool
			at, valid = validatePrimitiveRule(rule, body, at, j, steps, declaredObjects)
			if !valid {
				return nil, false
			}
		case 24:
			if j.depth != 0 || len(j.context) != 0 {
				return nil, false
			}
			id, ok := readID(body, &at)
			if !ok || !declaredClaims[id] || !accepted[id] {
				return nil, false
			}
			dep := entries[indexes[id]]
			if dep.kind != 1 || !bytes.Equal(j.conclusion, dep.formula) {
				return nil, false
			}
			usedClaims[id] = true
		default:
			return nil, false
		}
		if at != len(body) {
			return nil, false
		}
		steps = append(steps, j)
	}
	var final *extendedJudgment
	if len(steps) != 0 {
		final = steps[len(steps)-1]
	}
	if offset != len(p) || final == nil || final.depth != 0 || len(final.context) != 0 || !bytes.Equal(final.conclusion, claimFormula) || !sameIDSet(usedClaims, declaredClaims) {
		return nil, false
	}
	claimObjects := map[[32]byte]bool{}
	size, ok := scanExtendedFormula(claimFormula, 0, 1, claimObjects)
	if !ok || size != len(claimFormula) || !sameIDSet(claimObjects, declaredObjects) {
		return nil, false
	}
	return claimNode, true
}

func checkCorpusInput(data []byte) ([]byte, []byte, bool) {
	if len(data) < 11 || len(data) > maxProofBytes || !bytes.Equal(data[:7], []byte{'W', 'R', 'C', 'I', 0, 1, 1}) || int(binary.BigEndian.Uint32(data[7:11])) != len(data)-11 {
		return nil, nil, false
	}
	p := data[11:]
	offset := 0
	count, ok := readU32(p, &offset)
	if !ok || count > 4096 || uint64(count) > uint64(len(p)-offset)/37 {
		return nil, nil, false
	}
	entries := make([]corpusEntry, 0, count)
	indexes := map[[32]byte]int{}
	for n := uint32(0); n < count; n++ {
		declared, ok := readID(p, &offset)
		if !ok {
			return nil, nil, false
		}
		kind, deps, formula, used, ok := parseContentNode(p[offset:])
		if !ok {
			return nil, nil, false
		}
		content := append([]byte{}, p[offset:offset+used]...)
		offset += used
		var evidence []byte
		if kind == 1 {
			_, _, evidenceUsed, ok := node(p[offset:])
			if !ok {
				return nil, nil, false
			}
			evidence = append([]byte{}, p[offset:offset+evidenceUsed]...)
			offset += evidenceUsed
		}
		if _, found := indexes[declared]; found {
			return nil, nil, false
		}
		indexes[declared] = len(entries)
		entries = append(entries, corpusEntry{declared, kind, content, formula, evidence, deps})
	}
	for _, e := range entries {
		for _, d := range e.dependencies {
			at, found := indexes[d.id]
			if !found || entries[at].kind != d.kind {
				return nil, nil, false
			}
		}
	}
	states := make([]byte, len(entries))
	var visit func(int) bool
	visit = func(at int) bool {
		if states[at] == 1 {
			return true
		}
		if states[at] == 2 {
			return false
		}
		states[at] = 1
		for _, d := range entries[at].dependencies {
			if visit(indexes[d.id]) {
				return true
			}
		}
		states[at] = 2
		return false
	}
	for at := range entries {
		if visit(at) {
			return nil, nil, false
		}
	}
	for _, e := range entries {
		domain := "WRELA-CLAIM-ID-V1"
		if e.kind == 2 {
			domain = "WRELA-FORMAL-OBJECT-ID-V1"
		}
		h := sha256.Sum256(append(append([]byte(domain), 0), e.content...))
		if h != e.id {
			return nil, nil, false
		}
	}
	certCount, ok := readU32(p, &offset)
	if !ok || certCount > 4096 || uint64(certCount) > uint64(len(p)-offset)/64 {
		return nil, nil, false
	}
	certifications := map[[32]byte][32]byte{}
	for n := uint32(0); n < certCount; n++ {
		oid, ok := readID(p, &offset)
		if !ok {
			return nil, nil, false
		}
		cid, ok := readID(p, &offset)
		if !ok {
			return nil, nil, false
		}
		if _, duplicate := certifications[oid]; duplicate {
			return nil, nil, false
		}
		oi, ofound := indexes[oid]
		ci, cfound := indexes[cid]
		if !ofound || !cfound {
			return nil, nil, false
		}
		object, claim := entries[oi], entries[ci]
		exact, ok := exactUnique(object.formula)
		if !ok || object.kind != 2 || claim.kind != 1 || !sameRefs(object.dependencies, claim.dependencies) || !bytes.Equal(claim.formula, exact) {
			return nil, nil, false
		}
		certifications[oid] = cid
	}
	nameCount, ok := readU32(p, &offset)
	if !ok || nameCount > 4096 {
		return nil, nil, false
	}
	for n := uint32(0); n < nameCount; n++ {
		length, ok := readU32(p, &offset)
		if !ok || uint64(offset)+uint64(length) > uint64(len(p)) {
			return nil, nil, false
		}
		if !utf8.Valid(p[offset : offset+int(length)]) {
			return nil, nil, false
		}
		offset += int(length)
		if offset >= len(p) {
			return nil, nil, false
		}
		kind := p[offset]
		offset++
		id, ok := readID(p, &offset)
		if !ok {
			return nil, nil, false
		}
		at, found := indexes[id]
		if !found || entries[at].kind != kind {
			return nil, nil, false
		}
	}
	accepted := map[[32]byte]bool{}
	for _, entry := range entries {
		for _, d := range entry.dependencies {
			if !accepted[d.id] {
				return nil, nil, false
			}
		}
		if entry.kind == 1 {
			tag, body, used, ok := node(entry.evidence)
			if !ok || used != len(entry.evidence) {
				return nil, nil, false
			}
			if tag == 0x33 {
				formula, ok := checkProof(body)
				if !ok || len(entry.dependencies) != 0 || !bytes.Equal(formula, entry.formula) {
					return nil, nil, false
				}
			} else if tag == 0x32 {
				established, ok := checkCorpusProof(entry.evidence, entries, indexes, accepted)
				if !ok || !bytes.Equal(established, entry.content) {
					return nil, nil, false
				}
			} else {
				return nil, nil, false
			}
		} else {
			cid, found := certifications[entry.id]
			if !found || !accepted[cid] {
				return nil, nil, false
			}
			claim := entries[indexes[cid]]
			exact, ok := exactUnique(entry.formula)
			if !ok || claim.kind != 1 || !sameRefs(entry.dependencies, claim.dependencies) || !bytes.Equal(claim.formula, exact) {
				return nil, nil, false
			}
		}
		accepted[entry.id] = true
	}
	candidate := append([]byte{}, p[offset:]...)
	claimNode, ok := checkCorpusProof(candidate, entries, indexes, accepted)
	if !ok {
		return nil, nil, false
	}
	return claimNode, candidate, true
}

func identity(domain string, content []byte) string {
	h := sha256.New()
	h.Write([]byte(domain))
	h.Write([]byte{0})
	h.Write(content)
	return fmt.Sprintf("%x", h.Sum(nil))
}

type frontierEntry struct {
	level byte
	hash  [32]byte
}

func admissionLeaf(claim, proof [32]byte, request []byte) [32]byte {
	b := append([]byte("WRELA-CORPUS-ADMISSION-V1\x00"), claim[:]...)
	b = append(b, proof[:]...)
	requestHash := sha256.Sum256(append([]byte("WRELA-CORPUS-REQUEST-V1\x00"), request...))
	b = append(b, requestHash[:]...)
	return sha256.Sum256(append([]byte{0}, b...))
}

func frontierRoot(frontier []frontierEntry) [32]byte {
	if len(frontier) == 0 {
		return sha256.Sum256(nil)
	}
	root := frontier[0].hash
	for _, entry := range frontier[1:] {
		b := append([]byte{1}, entry.hash[:]...)
		b = append(b, root[:]...)
		root = sha256.Sum256(b)
	}
	return root
}

func readCorpusState(path, expected string) (uint64, []frontierEntry, bool) {
	file, err := os.Open(path)
	if err != nil {
		return 0, nil, false
	}
	defer file.Close()
	b, err := io.ReadAll(io.LimitReader(file, 2166))
	if err != nil || len(b) < 53 || len(b) > 2165 || !bytes.Equal(b[:7], []byte{'W', 'R', 'C', 'S', 0, 1, 1}) || int(binary.BigEndian.Uint32(b[7:11])) != len(b)-11 || b[11] != 1 {
		return 0, nil, false
	}
	count := binary.BigEndian.Uint64(b[12:20])
	frontierCount := int(b[52])
	if frontierCount != bits.OnesCount64(count) || len(b) != 53+frontierCount*33 {
		return 0, nil, false
	}
	frontier := make([]frontierEntry, frontierCount)
	offset := 53
	for i := range frontier {
		frontier[i].level = b[offset]
		copy(frontier[i].hash[:], b[offset+1:offset+33])
		offset += 33
		if frontier[i].level >= 64 || count&(uint64(1)<<frontier[i].level) == 0 || (i > 0 && frontier[i-1].level >= frontier[i].level) {
			return 0, nil, false
		}
	}
	root := frontierRoot(frontier)
	checkpoint := fmt.Sprintf("sha256:%d:%x", count, root)
	return count, frontier, bytes.Equal(root[:], b[20:52]) && checkpoint == expected
}

func appendFrontier(count uint64, frontier []frontierEntry, carry [32]byte) (uint64, []frontierEntry, bool) {
	if count == ^uint64(0) {
		return 0, nil, false
	}
	level := byte(0)
	for count&(uint64(1)<<level) != 0 {
		if len(frontier) == 0 || frontier[0].level != level {
			return 0, nil, false
		}
		b := append([]byte{1}, frontier[0].hash[:]...)
		b = append(b, carry[:]...)
		carry = sha256.Sum256(b)
		frontier = frontier[1:]
		level++
	}
	frontier = append([]frontierEntry{{level: level, hash: carry}}, frontier...)
	return count + 1, frontier, true
}

func candidateIDs(b []byte) (string, string, bool) {
	if bytes.HasPrefix(b, []byte{'W', 'R', 'P', 'I'}) {
		return "", "", false
	}
	if bytes.HasPrefix(b, []byte{'W', 'R', 'C', 'I'}) {
		claim, proof, ok := checkCorpusInput(b)
		if !ok {
			return "", "", false
		}
		return identity("WRELA-CLAIM-ID-V1", claim), identity("WRELA-PROOF-ID-V1", proof), true
	}
	claim, ok := checkProof(b)
	if !ok {
		return "", "", false
	}
	return identity("WRELA-CLAIM-ID-V1", claim), identity("WRELA-PROOF-ID-V1", b), true
}

func decodeCorpusStateBytes(b []byte) (uint64, []frontierEntry, bool) {
	if len(b) < 53 || len(b) > 2165 || !bytes.Equal(b[:7], []byte{'W', 'R', 'C', 'S', 0, 1, 1}) || int(binary.BigEndian.Uint32(b[7:11])) != len(b)-11 || b[11] != 1 {
		return 0, nil, false
	}
	count := binary.BigEndian.Uint64(b[12:20])
	n := int(b[52])
	if n != bits.OnesCount64(count) || len(b) != 53+n*33 {
		return 0, nil, false
	}
	frontier := make([]frontierEntry, n)
	offset := 53
	for i := range frontier {
		frontier[i].level = b[offset]
		copy(frontier[i].hash[:], b[offset+1:offset+33])
		offset += 33
		if frontier[i].level >= 64 || count&(uint64(1)<<frontier[i].level) == 0 || (i > 0 && frontier[i-1].level >= frontier[i].level) {
			return 0, nil, false
		}
	}
	root := frontierRoot(frontier)
	return count, frontier, bytes.Equal(root[:], b[20:52])
}

type journalEntry struct {
	claim, proof [32]byte
	request      []byte
}

func storeCheckpoint(count uint64, frontier []frontierEntry) string {
	return fmt.Sprintf("sha256:%d:%x", count, frontierRoot(frontier))
}
func encodeStoreState(count uint64, frontier []frontierEntry) []byte {
	root := frontierRoot(frontier)
	p := append([]byte{1}, make([]byte, 8)...)
	binary.BigEndian.PutUint64(p[1:9], count)
	p = append(p, root[:]...)
	p = append(p, byte(len(frontier)))
	for _, e := range frontier {
		p = append(p, e.level)
		p = append(p, e.hash[:]...)
	}
	out := append([]byte{'W', 'R', 'C', 'S', 0, 1, 1}, make([]byte, 4)...)
	binary.BigEndian.PutUint32(out[7:11], uint32(len(p)))
	return append(out, p...)
}
func encodeJournal(entries []journalEntry) ([]byte, bool) {
	out := append([]byte{'W', 'R', 'A', 'J', 0, 1, 1}, make([]byte, 8)...)
	binary.BigEndian.PutUint64(out[7:15], uint64(len(entries)))
	for _, e := range entries {
		if len(e.request) > maxProofBytes {
			return nil, false
		}
		if len(out) > maxJournalBytes-68-len(e.request) {
			return nil, false
		}
		out = append(out, e.claim[:]...)
		out = append(out, e.proof[:]...)
		n := make([]byte, 4)
		binary.BigEndian.PutUint32(n, uint32(len(e.request)))
		out = append(out, n...)
		out = append(out, e.request...)
	}
	return out, true
}
func parseJournal(data []byte) ([]journalEntry, bool) {
	if len(data) < 15 || len(data) > maxJournalBytes || !bytes.Equal(data[:7], []byte{'W', 'R', 'A', 'J', 0, 1, 1}) {
		return nil, false
	}
	count := binary.BigEndian.Uint64(data[7:15])
	if count > uint64((len(data)-15)/68) {
		return nil, false
	}
	at := 15
	out := []journalEntry{}
	for n := uint64(0); n < count; n++ {
		if at+68 > len(data) {
			return nil, false
		}
		var e journalEntry
		copy(e.claim[:], data[at:at+32])
		at += 32
		copy(e.proof[:], data[at:at+32])
		at += 32
		rawSize := binary.BigEndian.Uint32(data[at : at+4])
		at += 4
		if rawSize > maxProofBytes {
			return nil, false
		}
		size := int(rawSize)
		if at > len(data)-size {
			return nil, false
		}
		e.request = append([]byte{}, data[at:at+size]...)
		at += size
		out = append(out, e)
	}
	return out, at == len(data)
}
func sameRegularFile(before, other os.FileInfo) bool {
	if !other.Mode().IsRegular() || !os.SameFile(before, other) ||
		other.Size() != before.Size() || other.Mode() != before.Mode() ||
		!other.ModTime().Equal(before.ModTime()) {
		return false
	}
	beforeSec, beforeNsec, beforeOK := changeTime(before)
	otherSec, otherNsec, otherOK := changeTime(other)
	return beforeOK && otherOK && beforeSec == otherSec && beforeNsec == otherNsec
}

func openRegularCandidate(path string) (*os.File, error) {
	return os.OpenFile(path, os.O_RDONLY|syscall.O_NONBLOCK|syscall.O_NOFOLLOW, 0)
}

func readRegularFile(path string, limit int64) ([]byte, bool) {
	before, e := os.Lstat(path)
	if e != nil || !before.Mode().IsRegular() || before.Size() > limit {
		return nil, false
	}
	file, e := openRegularCandidate(path)
	if e != nil {
		return nil, false
	}
	defer file.Close()
	opened, e := file.Stat()
	if e != nil || !sameRegularFile(before, opened) {
		return nil, false
	}
	data, e := io.ReadAll(io.LimitReader(file, limit+1))
	if e != nil || int64(len(data)) != before.Size() {
		return nil, false
	}
	after, e := file.Stat()
	afterPath, pathError := os.Lstat(path)
	if e != nil || pathError != nil || !sameRegularFile(before, after) || !sameRegularFile(before, afterPath) {
		return nil, false
	}
	return data, true
}

func readRegularRange(path string, offset int64, length int, limit int64) ([]byte, bool) {
	before, e := os.Lstat(path)
	if e != nil || !before.Mode().IsRegular() || before.Size() > limit || offset < 0 || length < 0 || offset > before.Size()-int64(length) {
		return nil, false
	}
	file, e := openRegularCandidate(path)
	if e != nil {
		return nil, false
	}
	defer file.Close()
	opened, e := file.Stat()
	if e != nil || !sameRegularFile(before, opened) {
		return nil, false
	}
	data := make([]byte, length)
	if _, e = file.ReadAt(data, offset); e != nil {
		return nil, false
	}
	after, e := file.Stat()
	afterPath, pathError := os.Lstat(path)
	if e != nil || pathError != nil || !sameRegularFile(before, after) || !sameRegularFile(before, afterPath) {
		return nil, false
	}
	return data, true
}

func readJournalFile(path string) ([]byte, bool) {
	return readRegularFile(path, maxJournalBytes)
}

func changeTime(info os.FileInfo) (int64, int64, bool) {
	value := reflect.ValueOf(info.Sys())
	if value.Kind() == reflect.Ptr {
		value = value.Elem()
	}
	for _, name := range []string{"Ctim", "Ctimespec"} {
		field := value.FieldByName(name)
		if field.IsValid() {
			sec, nsec := field.FieldByName("Sec"), field.FieldByName("Nsec")
			if sec.IsValid() && nsec.IsValid() {
				return sec.Int(), nsec.Int(), true
			}
		}
	}
	return 0, 0, false
}

func parseCanonicalUint64(text string) (uint64, bool) {
	if text == "" || (text[0] == '0' && len(text) != 1) || (text[0] != '0' && (text[0] < '1' || text[0] > '9')) {
		return 0, false
	}
	for i := 1; i < len(text); i++ {
		if text[i] < '0' || text[i] > '9' {
			return 0, false
		}
	}
	value, e := strconv.ParseUint(text, 10, 64)
	return value, e == nil
}

func requireDirectory(path string) bool {
	info, e := os.Lstat(path)
	return e == nil && info.Mode().IsDir()
}

func isLowerHex(text string) bool {
	for i := 0; i < len(text); i++ {
		if (text[i] < '0' || text[i] > '9') && (text[i] < 'a' || text[i] > 'f') {
			return false
		}
	}
	return true
}

func isCurrentCheckerView(view, checker string, ordinal uint64, checkpoint string) bool {
	canonicalView, e := filepath.EvalSymlinks(view)
	if e != nil || filepath.Base(canonicalView) != checker {
		return false
	}
	generation := filepath.Dir(canonicalView)
	prefix := fmt.Sprintf("sha256:%d:", ordinal)
	if !strings.HasPrefix(checkpoint, prefix) {
		return false
	}
	digest := strings.TrimPrefix(checkpoint, prefix)
	if len(digest) != 64 || !isLowerHex(digest) {
		return false
	}
	base := fmt.Sprintf("generation-%020d-%s", ordinal, digest)
	name := filepath.Base(generation)
	suffix := strings.TrimPrefix(name, base+"-")
	if name != base && (suffix == name || len(suffix) != 16 || !isLowerHex(suffix)) {
		return false
	}
	current := filepath.Join(filepath.Dir(generation), "current")
	info, e := os.Lstat(current)
	if e != nil || info.Mode()&os.ModeSymlink == 0 {
		return false
	}
	resolved, e := filepath.EvalSymlinks(current)
	return e == nil && resolved == generation
}

// The coordinator fsyncs every staged file and directory before atomic publication.
func writeStaged(path string, data []byte) bool {
	f, e := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if e != nil {
		return false
	}
	defer f.Close()
	return func() bool {
		n, e := f.Write(data)
		return e == nil && n == len(data)
	}()
}
func materializePriorStore(src, dst string, entries []journalEntry) bool {
	if os.Mkdir(dst, 0700) != nil {
		return false
	}
	for _, name := range []string{"nodes", "proofs", "records", "requests"} {
		if os.Mkdir(filepath.Join(dst, name), 0700) != nil {
			return false
		}
	}
	accepted, ok := acceptedFrom(entries)
	if !ok {
		return false
	}
	for id := range accepted {
		content, valid := readRegularFile(filepath.Join(src, "nodes", fmt.Sprintf("%x", id)), maxProofBytes)
		if !valid {
			return false
		}
		domain := "WRELA-CLAIM-ID-V1"
		if len(content) > 0 && content[0] == 0x31 {
			domain = "WRELA-FORMAL-OBJECT-ID-V1"
		}
		if sha256.Sum256(append(append([]byte(domain), 0), content...)) != id ||
			!writeStaged(filepath.Join(dst, "nodes", fmt.Sprintf("%x", id)), content) {
			return false
		}
	}
	proofs := map[[32]byte]bool{}
	for _, entry := range entries {
		if !proofs[entry.proof] {
			proof, valid := readRegularFile(filepath.Join(src, "proofs", fmt.Sprintf("%x", entry.proof)), maxProofBytes)
			if !valid || sha256.Sum256(append([]byte("WRELA-PROOF-ID-V1\x00"), proof...)) != entry.proof ||
				!writeStaged(filepath.Join(dst, "proofs", fmt.Sprintf("%x", entry.proof)), proof) {
				return false
			}
			proofs[entry.proof] = true
		}
		if !persistPath(filepath.Join(dst, "requests", fmt.Sprintf("%x", entry.proof)), entry.request, maxProofBytes) {
			return false
		}
		if bytes.HasPrefix(entry.request, []byte{'W', 'R', 'P', 'F'}) {
			id, _, record, valid := reusableBare(entry.request)
			if !valid || !persistRecord(filepath.Join(dst, "records", fmt.Sprintf("%x", id)), id, record) {
				return false
			}
		}
	}
	return true
}
func wrapNode(tag byte, p []byte) []byte {
	out := append([]byte{tag}, make([]byte, 4)...)
	binary.BigEndian.PutUint32(out[1:5], uint32(len(p)))
	return append(out, p...)
}
func reusableBare(request []byte) ([32]byte, []byte, []byte, bool) {
	var zero [32]byte
	formula, ok := checkProof(request)
	if !ok {
		return zero, nil, nil, false
	}
	p := make([]byte, 4)
	p = append(p, formula...)
	content := wrapNode(0x30, p)
	id := sha256.Sum256(append([]byte("WRELA-CLAIM-ID-V1\x00"), content...))
	record := append(append([]byte{}, content...), wrapNode(0x33, request)...)
	return id, content, record, true
}
func thinIDs(request []byte) ([32]byte, [32]byte, []byte, bool) {
	var zero [32]byte
	tag, p, used, ok := node(request)
	if !ok || tag != 0x32 || used != len(request) {
		return zero, zero, nil, false
	}
	_, _, _, claimUsed, ok := parseContentNode(p)
	if !ok {
		return zero, zero, nil, false
	}
	claimNode := append([]byte{}, p[:claimUsed]...)
	claim := sha256.Sum256(append([]byte("WRELA-CLAIM-ID-V1\x00"), claimNode...))
	proof := sha256.Sum256(append([]byte("WRELA-PROOF-ID-V1\x00"), request...))
	return claim, proof, claimNode, true
}
func acceptedFrom(entries []journalEntry) (map[[32]byte]bool, bool) {
	accepted := map[[32]byte]bool{}
	for _, e := range entries {
		accepted[e.claim] = true
		if bytes.HasPrefix(e.request, []byte{'W', 'R', 'P', 'F'}) {
			id, _, _, ok := reusableBare(e.request)
			if !ok {
				return nil, false
			}
			accepted[id] = true
		} else {
			var claim []byte
			var ok bool
			if bytes.HasPrefix(e.request, []byte{'W', 'R', 'C', 'I'}) {
				claim, _, ok = checkCorpusInput(e.request)
			} else {
				_, _, claim, ok = thinIDs(e.request)
			}
			if !ok {
				return nil, false
			}
			_, deps, _, _, ok := parseContentNode(claim)
			if !ok {
				return nil, false
			}
			for _, d := range deps {
				accepted[d.id] = true
			}
		}
	}
	return accepted, true
}
func readLimited(path string) ([]byte, bool) {
	f, e := os.Open(path)
	if e != nil {
		return nil, false
	}
	defer f.Close()
	b, e := io.ReadAll(io.LimitReader(f, maxProofBytes+1))
	return b, e == nil && len(b) <= maxProofBytes
}
func validateStore(view string, ordinal uint64) ([]journalEntry, uint64, []frontierEntry, string, bool) {
	if !requireDirectory(view) || !requireDirectory(filepath.Join(view, "nodes")) || !requireDirectory(filepath.Join(view, "proofs")) {
		return nil, 0, nil, "", false
	}
	journalData, ok := readJournalFile(filepath.Join(view, "journal"))
	if !ok {
		return nil, 0, nil, "", false
	}
	entries, ok := parseJournal(journalData)
	if !ok || uint64(len(entries)) != ordinal {
		return nil, 0, nil, "", false
	}
	stateData, ok := readRegularFile(filepath.Join(view, "state"), maxStateBytes)
	if !ok {
		return nil, 0, nil, "", false
	}
	count, stateFrontier, ok := decodeCorpusStateBytes(stateData)
	if !ok || count != ordinal {
		return nil, 0, nil, "", false
	}
	frontier := []frontierEntry{}
	n := uint64(0)
	for _, entry := range entries {
		var aok bool
		n, frontier, aok = appendFrontier(n, frontier, admissionLeaf(entry.claim, entry.proof, entry.request))
		if !aok {
			return nil, 0, nil, "", false
		}
	}
	if len(frontier) != len(stateFrontier) {
		return nil, 0, nil, "", false
	}
	for i := range frontier {
		if frontier[i] != stateFrontier[i] {
			return nil, 0, nil, "", false
		}
	}
	cp := storeCheckpoint(n, frontier)
	meta, ok := readRegularFile(filepath.Join(view, "generation"), maxGenerationBytes)
	if !ok || string(meta) != fmt.Sprintf("%d:%s\n", ordinal, cp) {
		return nil, 0, nil, "", false
	}
	for _, entry := range entries {
		var requestClaim, requestProof [32]byte
		if bytes.HasPrefix(entry.request, []byte{'W', 'R', 'P', 'F'}) {
			formula, valid := checkProof(entry.request)
			if !valid {
				return nil, 0, nil, "", false
			}
			requestClaim = sha256.Sum256(append([]byte("WRELA-CLAIM-ID-V1\x00"), formula...))
			requestProof = sha256.Sum256(append([]byte("WRELA-PROOF-ID-V1\x00"), entry.request...))
		} else if bytes.HasPrefix(entry.request, []byte{'W', 'R', 'C', 'I'}) {
			claimBytes, proofBytes, valid := checkCorpusInput(entry.request)
			if !valid {
				return nil, 0, nil, "", false
			}
			requestClaim = sha256.Sum256(append([]byte("WRELA-CLAIM-ID-V1\x00"), claimBytes...))
			requestProof = sha256.Sum256(append([]byte("WRELA-PROOF-ID-V1\x00"), proofBytes...))
		} else {
			var valid bool
			requestClaim, requestProof, _, valid = thinIDs(entry.request)
			if !valid {
				return nil, 0, nil, "", false
			}
		}
		if requestClaim != entry.claim || requestProof != entry.proof {
			return nil, 0, nil, "", false
		}
		nodeBytes, valid := readRegularFile(filepath.Join(view, "nodes", fmt.Sprintf("%x", entry.claim)), maxProofBytes)
		if !valid || sha256.Sum256(append([]byte("WRELA-CLAIM-ID-V1\x00"), nodeBytes...)) != entry.claim {
			return nil, 0, nil, "", false
		}
		proofBytes, valid := readRegularFile(filepath.Join(view, "proofs", fmt.Sprintf("%x", entry.proof)), maxProofBytes)
		if !valid || sha256.Sum256(append([]byte("WRELA-PROOF-ID-V1\x00"), proofBytes...)) != entry.proof {
			return nil, 0, nil, "", false
		}
	}
	accepted, ok := acceptedFrom(entries)
	if !ok {
		return nil, 0, nil, "", false
	}
	stored := map[[32]byte]bool{}
	nodeItems, e := os.ReadDir(filepath.Join(view, "nodes"))
	if e != nil {
		return nil, 0, nil, "", false
	}
	for _, item := range nodeItems {
		if item.IsDir() {
			return nil, 0, nil, "", false
		}
		raw, e := hex.DecodeString(item.Name())
		if e != nil || len(raw) != 32 {
			return nil, 0, nil, "", false
		}
		var id [32]byte
		copy(id[:], raw)
		if item.Name() != fmt.Sprintf("%x", id) || stored[id] {
			return nil, 0, nil, "", false
		}
		content, valid := readRegularFile(filepath.Join(view, "nodes", item.Name()), maxProofBytes)
		if !valid {
			return nil, 0, nil, "", false
		}
		domain := "WRELA-CLAIM-ID-V1"
		if len(content) > 0 && content[0] == 0x31 {
			domain = "WRELA-FORMAL-OBJECT-ID-V1"
		}
		if sha256.Sum256(append(append([]byte(domain), 0), content...)) != id {
			return nil, 0, nil, "", false
		}
		stored[id] = true
	}
	if len(stored) != len(accepted) {
		return nil, 0, nil, "", false
	}
	for id := range accepted {
		if !stored[id] {
			return nil, 0, nil, "", false
		}
	}
	expectedProofs := map[[32]byte]bool{}
	for _, entry := range entries {
		expectedProofs[entry.proof] = true
	}
	proofItems, e := os.ReadDir(filepath.Join(view, "proofs"))
	if e != nil || len(proofItems) != len(expectedProofs) {
		return nil, 0, nil, "", false
	}
	for _, item := range proofItems {
		raw, e := hex.DecodeString(item.Name())
		if e != nil || len(raw) != 32 {
			return nil, 0, nil, "", false
		}
		var id [32]byte
		copy(id[:], raw)
		if item.Name() != fmt.Sprintf("%x", id) || item.IsDir() || !expectedProofs[id] {
			return nil, 0, nil, "", false
		}
	}
	return entries, n, frontier, cp, true
}
func persistPath(path string, data []byte, limit int64) bool {
	if _, e := os.Lstat(path); e == nil {
		old, ok := readRegularFile(path, limit)
		return ok && bytes.Equal(old, data)
	} else if !os.IsNotExist(e) {
		return false
	}
	return writeStaged(path, data)
}
func persistRecord(path string, id [32]byte, data []byte) bool {
	if _, e := os.Lstat(path); e == nil {
		existing, ok := readRegularFile(path, maxJournalBytes)
		if !ok {
			return false
		}
		contentTag, _, contentUsed, ok := node(existing)
		if !ok {
			return false
		}
		evidenceTag, proof, evidenceUsed, ok := node(existing[contentUsed:])
		if !ok || contentTag != 0x30 || evidenceTag != 0x33 || contentUsed+evidenceUsed != len(existing) {
			return false
		}
		existingID, _, canonical, ok := reusableBare(proof)
		return ok && existingID == id && bytes.Equal(canonical, existing)
	} else if !os.IsNotExist(e) {
		return false
	}
	return writeStaged(path, data)
}
func persistFile(dir string, id [32]byte, data []byte) bool {
	return persistPath(filepath.Join(dir, fmt.Sprintf("%x", id)), data, maxProofBytes)
}
func wrciAvailable(data []byte) ([]corpusEntry, map[[32]byte][32]byte, bool) {
	if len(data) < 11 || !bytes.Equal(data[:7], []byte{'W', 'R', 'C', 'I', 0, 1, 1}) {
		return nil, nil, false
	}
	p := data[11:]
	offset := 0
	count, ok := readU32(p, &offset)
	if !ok {
		return nil, nil, false
	}
	entries := []corpusEntry{}
	for n := uint32(0); n < count; n++ {
		id, ok := readID(p, &offset)
		if !ok {
			return nil, nil, false
		}
		kind, deps, formula, used, ok := parseContentNode(p[offset:])
		if !ok {
			return nil, nil, false
		}
		content := append([]byte{}, p[offset:offset+used]...)
		offset += used
		if kind == 1 {
			_, _, used, ok = node(p[offset:])
			if !ok {
				return nil, nil, false
			}
			offset += used
		}
		entries = append(entries, corpusEntry{id, kind, content, formula, nil, deps})
	}
	n, ok := readU32(p, &offset)
	if !ok {
		return nil, nil, false
	}
	certs := map[[32]byte][32]byte{}
	for i := uint32(0); i < n; i++ {
		oid, ok := readID(p, &offset)
		if !ok {
			return nil, nil, false
		}
		cid, ok := readID(p, &offset)
		if !ok {
			return nil, nil, false
		}
		certs[oid] = cid
	}
	return entries, certs, true
}
func validateCandidateStore(view string, request []byte, entries []journalEntry) ([32]byte, [32]byte, []byte, []byte, []corpusEntry, int, bool) {
	var zero [32]byte
	if bytes.HasPrefix(request, []byte{'W', 'R', 'P', 'F'}) {
		formula, ok := checkProof(request)
		if !ok {
			return zero, zero, nil, nil, nil, 0, false
		}
		claim := sha256.Sum256(append([]byte("WRELA-CLAIM-ID-V1\x00"), formula...))
		proof := sha256.Sum256(append([]byte("WRELA-PROOF-ID-V1\x00"), request...))
		return claim, proof, append([]byte{}, formula...), append([]byte{}, request...), nil, 0, true
	}
	if bytes.HasPrefix(request, []byte{'W', 'R', 'C', 'I'}) {
		claimNode, proofBytes, ok := checkCorpusInput(request)
		if !ok {
			return zero, zero, nil, nil, nil, 0, false
		}
		claim := sha256.Sum256(append([]byte("WRELA-CLAIM-ID-V1\x00"), claimNode...))
		proof := sha256.Sum256(append([]byte("WRELA-PROOF-ID-V1\x00"), proofBytes...))
		_, claimDependencies, _, _, ok := parseContentNode(claimNode)
		if !ok {
			return zero, zero, nil, nil, nil, 0, false
		}
		requiredObjects := map[[32]byte]bool{}
		for _, dependency := range claimDependencies {
			if dependency.kind == 2 {
				requiredObjects[dependency.id] = true
			}
		}
		accepted, ok := acceptedFrom(entries)
		if !ok {
			return zero, zero, nil, nil, nil, 0, false
		}
		available, certs, ok := wrciAvailable(request)
		if !ok {
			return zero, zero, nil, nil, nil, 0, false
		}
		additions := []corpusEntry{}
		for _, item := range available {
			if item.kind == 1 {
				stored, valid := readRegularFile(filepath.Join(view, "nodes", fmt.Sprintf("%x", item.id)), maxProofBytes)
				if !valid || !accepted[item.id] || !bytes.Equal(stored, item.content) {
					return zero, zero, nil, nil, nil, 0, false
				}
			} else {
				cert, found := certs[item.id]
				if !found || !accepted[cert] {
					return zero, zero, nil, nil, nil, 0, false
				}
				if requiredObjects[item.id] {
					additions = append(additions, item)
				}
			}
		}
		return claim, proof, claimNode, proofBytes, additions, 0, true
	}
	claim, proof, claimNode, ok := thinIDs(request)
	if !ok {
		return zero, zero, nil, nil, nil, 0, false
	}
	_, deps, _, _, ok := parseContentNode(claimNode)
	if !ok {
		return zero, zero, nil, nil, nil, 0, false
	}
	acceptedIDs, ok := acceptedFrom(entries)
	if !ok {
		return zero, zero, nil, nil, nil, 0, false
	}
	corpusEntries := []corpusEntry{}
	indexes := map[[32]byte]int{}
	accepted := map[[32]byte]bool{}
	reads := 0
	for _, d := range deps {
		if !acceptedIDs[d.id] {
			return zero, zero, nil, nil, nil, 0, false
		}
		content, valid := readRegularFile(filepath.Join(view, "nodes", fmt.Sprintf("%x", d.id)), maxProofBytes)
		if !valid {
			return zero, zero, nil, nil, nil, 0, false
		}
		kind, children, formula, used, ok := parseContentNode(content)
		if !ok || used != len(content) || kind != d.kind {
			return zero, zero, nil, nil, nil, 0, false
		}
		indexes[d.id] = len(corpusEntries)
		corpusEntries = append(corpusEntries, corpusEntry{d.id, kind, content, formula, nil, children})
		accepted[d.id] = true
		reads++
	}
	checked, ok := checkCorpusProof(request, corpusEntries, indexes, accepted)
	if !ok || !bytes.Equal(checked, claimNode) {
		return zero, zero, nil, nil, nil, 0, false
	}
	return claim, proof, claimNode, append([]byte{}, request...), nil, reads, true
}
func writeDerived(view string, entries []journalEntry, frontier []frontierEntry) bool {
	for _, name := range []string{"authorizations", "certifications", "indexes", "offsets", "tiles", "cache"} {
		dir := filepath.Join(view, name)
		if os.MkdirAll(dir, 0700) != nil {
			return false
		}
		if !writeStaged(filepath.Join(dir, "root"), []byte(storeCheckpoint(uint64(len(entries)), frontier))) {
			return false
		}
	}
	leaves := make([][32]byte, len(entries))
	for i, e := range entries {
		leaves[i] = admissionLeaf(e.claim, e.proof, e.request)
	}
	var tree *merkleTree
	if len(leaves) == 0 && len(frontier) != 0 {
		return false
	} else if len(leaves) != 0 {
		var ok bool
		tree, ok = buildMerkleTree(leaves)
		if !ok || tree.hash != frontierRoot(frontier) {
			return false
		}
	}
	type authorization struct {
		index, offset int
	}
	authorizations := map[[32]byte]authorization{}
	certifications := map[[32]byte][32]byte{}
	journalOffset := 15
	for i, e := range entries {
		ids := [][32]byte{e.claim}
		if bytes.HasPrefix(e.request, []byte{'W', 'R', 'P', 'F'}) {
			id, _, _, ok := reusableBare(e.request)
			if !ok {
				return false
			}
			ids = append(ids, id)
		} else {
			var claim []byte
			var ok bool
			if bytes.HasPrefix(e.request, []byte{'W', 'R', 'C', 'I'}) {
				claim, _, ok = checkCorpusInput(e.request)
			} else {
				_, _, claim, ok = thinIDs(e.request)
			}
			if !ok {
				return false
			}
			_, deps, _, _, ok := parseContentNode(claim)
			if !ok {
				return false
			}
			for _, d := range deps {
				ids = append(ids, d.id)
			}
		}
		for _, id := range ids {
			authorizations[id] = authorization{i, journalOffset}
		}
		if bytes.HasPrefix(e.request, []byte{'W', 'R', 'C', 'I'}) {
			_, certs, ok := wrciAvailable(e.request)
			if !ok {
				return false
			}
			for object, claim := range certs {
				certifications[object] = claim
			}
		}
		journalOffset += 68 + len(e.request)
	}
	for id, auth := range authorizations {
		e := entries[auth.index]
		path, ok := tree.path(auth.index)
		if !ok {
			return false
		}
		text := fmt.Sprintf("%d %d %x %x %d %x\n", auth.index, auth.offset, e.claim, e.proof, len(e.request), sha256.Sum256(e.request))
		for _, step := range path {
			side := "R"
			if step.left {
				side = "L"
			}
			text += fmt.Sprintf("%s %x\n", side, step.hash)
		}
		if !writeStaged(filepath.Join(view, "indexes", fmt.Sprintf("%x", id)), []byte(text)) ||
			!writeStaged(filepath.Join(view, "authorizations", fmt.Sprintf("%x", id)), []byte(fmt.Sprintf("%d %x %x\n", auth.index, e.claim, e.proof))) {
			return false
		}
	}
	for object, claim := range certifications {
		if !writeStaged(filepath.Join(view, "certifications", fmt.Sprintf("%x", object)), []byte(fmt.Sprintf("%x\n", claim))) {
			return false
		}
	}
	return true
}

type pathStep struct {
	left bool
	hash [32]byte
}

type merkleTree struct {
	size        int
	hash        [32]byte
	left, right *merkleTree
}

func buildMerkleTree(leaves [][32]byte) (*merkleTree, bool) {
	if len(leaves) == 0 {
		return nil, false
	}
	if len(leaves) == 1 {
		return &merkleTree{size: 1, hash: leaves[0]}, true
	}
	split := 1
	for split*2 < len(leaves) {
		split *= 2
	}
	left, ok := buildMerkleTree(leaves[:split])
	if !ok {
		return nil, false
	}
	right, ok := buildMerkleTree(leaves[split:])
	if !ok {
		return nil, false
	}
	b := append([]byte{1}, left.hash[:]...)
	b = append(b, right.hash[:]...)
	return &merkleTree{size: len(leaves), hash: sha256.Sum256(b), left: left, right: right}, true
}

func (tree *merkleTree) path(index int) ([]pathStep, bool) {
	if tree == nil || index < 0 || index >= tree.size {
		return nil, false
	}
	if tree.size == 1 {
		return nil, true
	}
	if tree.left == nil || tree.right == nil {
		return nil, false
	}
	if index < tree.left.size {
		path, ok := tree.left.path(index)
		return append(path, pathStep{false, tree.right.hash}), ok
	}
	path, ok := tree.right.path(index - tree.left.size)
	return append(path, pathStep{true, tree.left.hash}), ok
}
func merklePathSides(count, index uint64) ([]bool, bool) {
	if count == 0 || index >= count {
		return nil, false
	}
	if count == 1 {
		return nil, true
	}
	split := uint64(1) << (bits.Len64(count-1) - 1)
	if index < split {
		path, ok := merklePathSides(split, index)
		return append(path, false), ok
	}
	path, ok := merklePathSides(count-split, index-split)
	return append(path, true), ok
}
func authDependency(view string, id [32]byte, root [32]byte, count uint64) bool {
	data, ok := readRegularFile(filepath.Join(view, "indexes", fmt.Sprintf("%x", id)), maxIndexBytes)
	if !ok || len(data) == 0 || data[len(data)-1] != '\n' {
		return false
	}
	body := string(data[:len(data)-1])
	if body == "" || strings.ContainsRune(body, '\r') {
		return false
	}
	lines := strings.Split(body, "\n")
	for _, line := range lines {
		if line == "" {
			return false
		}
	}
	head := strings.Split(lines[0], " ")
	if len(head) != 6 {
		return false
	}
	leafIndex, valid := parseCanonicalUint64(head[0])
	if !valid {
		return false
	}
	expectedSides, valid := merklePathSides(count, leafIndex)
	if !valid || len(expectedSides) != len(lines)-1 {
		return false
	}
	offsetValue, valid := parseCanonicalUint64(head[1])
	if !valid || offsetValue > maxJournalBytes {
		return false
	}
	offset := int64(offsetValue)
	claimBytes, e := hex.DecodeString(head[2])
	if e != nil || len(claimBytes) != 32 || head[2] != strings.ToLower(head[2]) {
		return false
	}
	proofBytes, e := hex.DecodeString(head[3])
	if e != nil || len(proofBytes) != 32 || head[3] != strings.ToLower(head[3]) {
		return false
	}
	var claim, proof [32]byte
	copy(claim[:], claimBytes)
	copy(proof[:], proofBytes)
	requestLength, valid := parseCanonicalUint64(head[4])
	if !valid || requestLength > maxProofBytes {
		return false
	}
	requestLen := int(requestLength)
	if offset < 15 || offset > int64(maxJournalBytes-68-requestLen) {
		return false
	}
	cachedRequestHash, e := hex.DecodeString(head[5])
	if e != nil || len(cachedRequestHash) != 32 || head[5] != strings.ToLower(head[5]) {
		return false
	}
	record, ok := readRegularRange(filepath.Join(view, "journal"), offset, 68+requestLen, maxJournalBytes)
	if !ok {
		return false
	}
	actualRequestHash := sha256.Sum256(record[68:])
	if !bytes.Equal(record[:32], claim[:]) || !bytes.Equal(record[32:64], proof[:]) || int(binary.BigEndian.Uint32(record[64:68])) != requestLen || !bytes.Equal(actualRequestHash[:], cachedRequestHash) {
		return false
	}
	digest := admissionLeaf(claim, proof, record[68:])
	for pathIndex, line := range lines[1:] {
		parts := strings.Split(line, " ")
		if len(parts) != 2 {
			return false
		}
		raw, e := hex.DecodeString(parts[1])
		if e != nil || len(raw) != 32 || parts[1] != strings.ToLower(parts[1]) || expectedSides[pathIndex] != (parts[0] == "L") {
			return false
		}
		var sibling [32]byte
		copy(sibling[:], raw)
		var b []byte
		if parts[0] == "L" {
			b = append([]byte{1}, sibling[:]...)
			b = append(b, digest[:]...)
		} else if parts[0] == "R" {
			b = append([]byte{1}, digest[:]...)
			b = append(b, sibling[:]...)
		} else {
			return false
		}
		digest = sha256.Sum256(b)
	}
	if digest != root {
		return false
	}
	if id == claim {
		return true
	}
	nodeBytes, nodeOK := readRegularFile(filepath.Join(view, "nodes", fmt.Sprintf("%x", claim)), maxProofBytes)
	if nodeOK && sha256.Sum256(append([]byte("WRELA-CLAIM-ID-V1\x00"), nodeBytes...)) != claim {
		return false
	}
	if nodeOK && len(nodeBytes) > 0 && nodeBytes[0] == 0x30 {
		_, deps, _, _, ok := parseContentNode(nodeBytes)
		if ok {
			for _, d := range deps {
				if d.id == id {
					return true
				}
			}
		}
	}
	p, proofOK := readRegularFile(filepath.Join(view, "proofs", fmt.Sprintf("%x", proof)), maxProofBytes)
	if proofOK && sha256.Sum256(append([]byte("WRELA-PROOF-ID-V1\x00"), p...)) != proof {
		return false
	}
	if proofOK && bytes.HasPrefix(p, []byte{'W', 'R', 'P', 'F'}) {
		derived, _, _, ok := reusableBare(p)
		return ok && derived == id
	}
	return false
}
func validateCandidateWarm(view string, request []byte, ordinal uint64, expected string) ([32]byte, [32]byte, int, bool) {
	var zero [32]byte
	if !requireDirectory(view) || !requireDirectory(filepath.Join(view, "indexes")) || !requireDirectory(filepath.Join(view, "nodes")) || !requireDirectory(filepath.Join(view, "proofs")) {
		return zero, zero, 0, false
	}
	state, ok := readRegularFile(filepath.Join(view, "state"), maxStateBytes)
	if !ok {
		return zero, zero, 0, false
	}
	count, frontier, ok := decodeCorpusStateBytes(state)
	if !ok || count != ordinal {
		return zero, zero, 0, false
	}
	cp := storeCheckpoint(count, frontier)
	if cp != expected {
		return zero, zero, 0, false
	}
	meta, ok := readRegularFile(filepath.Join(view, "generation"), maxGenerationBytes)
	if !ok || string(meta) != fmt.Sprintf("%d:%s\n", ordinal, cp) {
		return zero, zero, 0, false
	}
	if bytes.HasPrefix(request, []byte{'W', 'R', 'P', 'F'}) {
		formula, ok := checkProof(request)
		if !ok {
			return zero, zero, 0, false
		}
		return sha256.Sum256(append([]byte("WRELA-CLAIM-ID-V1\x00"), formula...)), sha256.Sum256(append([]byte("WRELA-PROOF-ID-V1\x00"), request...)), 0, true
	}
	claim, proof, claimNode, ok := thinIDs(request)
	if !ok {
		return zero, zero, 0, false
	}
	_, deps, _, _, ok := parseContentNode(claimNode)
	if !ok {
		return zero, zero, 0, false
	}
	root := frontierRoot(frontier)
	entries := []corpusEntry{}
	indexes := map[[32]byte]int{}
	accepted := map[[32]byte]bool{}
	for _, d := range deps {
		if !authDependency(view, d.id, root, count) {
			return zero, zero, 0, false
		}
		content, valid := readRegularFile(filepath.Join(view, "nodes", fmt.Sprintf("%x", d.id)), maxProofBytes)
		if !valid {
			return zero, zero, 0, false
		}
		kind, children, formula, used, ok := parseContentNode(content)
		domain := "WRELA-CLAIM-ID-V1"
		if d.kind == 2 {
			domain = "WRELA-FORMAL-OBJECT-ID-V1"
		}
		if !ok || kind != d.kind || used != len(content) || sha256.Sum256(append(append([]byte(domain), 0), content...)) != d.id {
			return zero, zero, 0, false
		}
		indexes[d.id] = len(entries)
		entries = append(entries, corpusEntry{d.id, kind, content, formula, nil, children})
		accepted[d.id] = true
	}
	checked, ok := checkCorpusProof(request, entries, indexes, accepted)
	if !ok || !bytes.Equal(checked, claimNode) {
		return zero, zero, 0, false
	}
	return claim, proof, len(entries), true
}
func prepareStore(prior, candidate, priorCP, nextCP, dest string, ordinal uint64) (string, bool) {
	if ordinal == 0 {
		return "", false
	}
	entries, count, frontier, cp, ok := validateStore(prior, ordinal-1)
	if !ok || cp != priorCP {
		return "", false
	}
	request, ok := readLimited(candidate)
	if !ok {
		return "", false
	}
	claim, proof, claimNode, proofBytes, additions, _, ok := validateCandidateStore(prior, request, entries)
	if !ok {
		return "", false
	}
	next, newFrontier, ok := appendFrontier(count, frontier, admissionLeaf(claim, proof, request))
	if !ok || next != ordinal || storeCheckpoint(next, newFrontier) != nextCP {
		return "", false
	}
	if !materializePriorStore(prior, dest, entries) {
		return "", false
	}
	if !persistFile(filepath.Join(dest, "nodes"), claim, claimNode) || !persistFile(filepath.Join(dest, "proofs"), proof, proofBytes) || !persistPath(filepath.Join(dest, "requests", fmt.Sprintf("%x", proof)), request, maxProofBytes) {
		return "", false
	}
	for _, item := range additions {
		if !persistFile(filepath.Join(dest, "nodes"), item.id, item.content) {
			return "", false
		}
	}
	if bytes.HasPrefix(request, []byte{'W', 'R', 'P', 'F'}) {
		id, content, record, ok := reusableBare(request)
		if !ok || !persistFile(filepath.Join(dest, "nodes"), id, content) {
			return "", false
		}
		recordPath := filepath.Join(dest, "records", fmt.Sprintf("%x", id))
		if !persistRecord(recordPath, id, record) {
			return "", false
		}
	}
	entries = append(entries, journalEntry{claim, proof, request})
	journal, ok := encodeJournal(entries)
	if !ok || !writeStaged(filepath.Join(dest, "journal"), journal) || !writeStaged(filepath.Join(dest, "state"), encodeStoreState(next, newFrontier)) || !writeStaged(filepath.Join(dest, "generation"), []byte(fmt.Sprintf("%d:%s\n", next, nextCP))) || !writeDerived(dest, entries, newFrontier) {
		return "", false
	}
	return fmt.Sprintf("PREPARED claim=%x proof=%x checkpoint=%s frontier=%x\n", claim, proof, nextCP, encodeStoreState(next, newFrontier)), true
}
func ordinalFromView(view string) (uint64, bool) {
	data, ok := readJournalFile(filepath.Join(view, "journal"))
	if !ok {
		return 0, false
	}
	entries, ok := parseJournal(data)
	return uint64(len(entries)), ok
}
func countIdentities(view string) (int, bool) {
	nodes, e := os.ReadDir(filepath.Join(view, "nodes"))
	if e != nil {
		return 0, false
	}
	proofs, e := os.ReadDir(filepath.Join(view, "proofs"))
	return len(nodes) + len(proofs), e == nil
}
func reconstructStore(source, dest string, ordinal uint64, replay bool, expectedCheckpoint string) (string, bool) {
	if !requireDirectory(source) || !requireDirectory(filepath.Join(source, "nodes")) || !requireDirectory(filepath.Join(source, "proofs")) {
		return "", false
	}
	data, ok := readJournalFile(filepath.Join(source, "journal"))
	if !ok {
		return "", false
	}
	sourceEntries, ok := parseJournal(data)
	if !ok || uint64(len(sourceEntries)) != ordinal || os.Mkdir(dest, 0700) != nil {
		return "", false
	}
	for _, n := range []string{"nodes", "proofs", "records", "requests"} {
		if os.Mkdir(filepath.Join(dest, n), 0700) != nil {
			return "", false
		}
	}
	entries := []journalEntry{}
	frontier := []frontierEntry{}
	count := uint64(0)
	loads := 0
	for _, expected := range sourceEntries {
		claim, proof, claimNode, proofBytes, additions, reads, ok := validateCandidateStore(dest, expected.request, entries)
		if !ok || claim != expected.claim || proof != expected.proof {
			return "", false
		}
		sourceClaim, valid := readRegularFile(filepath.Join(source, "nodes", fmt.Sprintf("%x", claim)), maxProofBytes)
		if !valid || !bytes.Equal(sourceClaim, claimNode) {
			return "", false
		}
		sourceProof, valid := readRegularFile(filepath.Join(source, "proofs", fmt.Sprintf("%x", proof)), maxProofBytes)
		if !valid || !bytes.Equal(sourceProof, proofBytes) {
			return "", false
		}
		for _, item := range additions {
			sourceNode, valid := readRegularFile(filepath.Join(source, "nodes", fmt.Sprintf("%x", item.id)), maxProofBytes)
			if !valid || !bytes.Equal(sourceNode, item.content) {
				return "", false
			}
		}
		if !persistFile(filepath.Join(dest, "nodes"), claim, claimNode) || !persistFile(filepath.Join(dest, "proofs"), proof, proofBytes) || !persistPath(filepath.Join(dest, "requests", fmt.Sprintf("%x", proof)), expected.request, maxProofBytes) {
			return "", false
		}
		for _, item := range additions {
			if !persistFile(filepath.Join(dest, "nodes"), item.id, item.content) {
				return "", false
			}
		}
		if bytes.HasPrefix(expected.request, []byte{'W', 'R', 'P', 'F'}) {
			id, content, record, ok := reusableBare(expected.request)
			sourceNode, valid := readRegularFile(filepath.Join(source, "nodes", fmt.Sprintf("%x", id)), maxProofBytes)
			if !valid || !bytes.Equal(sourceNode, content) {
				return "", false
			}
			if !ok || !persistFile(filepath.Join(dest, "nodes"), id, content) {
				return "", false
			}
			p := filepath.Join(dest, "records", fmt.Sprintf("%x", id))
			if !persistRecord(p, id, record) {
				return "", false
			}
		}
		entries = append(entries, expected)
		count, frontier, ok = appendFrontier(count, frontier, admissionLeaf(claim, proof, expected.request))
		if !ok {
			return "", false
		}
		if reads < 1 {
			reads = 1
		}
		loads += reads
	}
	cp := storeCheckpoint(count, frontier)
	if cp != expectedCheckpoint {
		return "", false
	}
	journal, ok := encodeJournal(entries)
	if !ok || !writeStaged(filepath.Join(dest, "journal"), journal) || !writeStaged(filepath.Join(dest, "state"), encodeStoreState(count, frontier)) || !writeStaged(filepath.Join(dest, "generation"), []byte(fmt.Sprintf("%d:%s\n", count, cp))) || !writeDerived(dest, entries, frontier) {
		return "", false
	}
	identities, valid := countIdentities(dest)
	if !valid {
		return "", false
	}
	if replay {
		return fmt.Sprintf("REPLAYED admissions=%d identities=%d checkpoint=%s mode=cold proof_replays=%d corpus_nodes_loaded=%d\n", count, identities, cp, count, loads), true
	}
	return fmt.Sprintf("REBUILT checkpoint=%s caches=discarded\n", cp), true
}
func storeDispatch(args []string) bool {
	if len(args) < 2 || !strings.HasPrefix(args[1], "--store-") {
		return false
	}
	command, output, ok := args[1], "", false
	switch command {
	case "--store-init":
		if len(args) == 4 {
			ordinal, valid := parseCanonicalUint64(args[3])
			if !valid || ordinal != 0 {
				break
			}
			view := args[2]
			ok = os.Mkdir(view, 0700) == nil
			for _, n := range []string{"nodes", "proofs", "records", "requests"} {
				ok = ok && os.Mkdir(filepath.Join(view, n), 0700) == nil
			}
			frontier := []frontierEntry{}
			journal, _ := encodeJournal(nil)
			cp := storeCheckpoint(0, frontier)
			ok = ok && writeStaged(filepath.Join(view, "journal"), journal) && writeStaged(filepath.Join(view, "state"), encodeStoreState(0, frontier)) && writeStaged(filepath.Join(view, "generation"), []byte("0:"+cp+"\n")) && writeDerived(view, nil, frontier)
			output = cp + "\n"
		}
	case "--store-validate":
		if len(args) == 4 {
			if ordinal, valid := parseCanonicalUint64(args[3]); valid {
				_, _, _, cp, valid := validateStore(args[2], ordinal)
				ok = valid
				output = cp + "\n"
			}
		}
	case "--store-propose":
		if len(args) == 5 {
			if ordinal, valid := ordinalFromView(args[2]); valid {
				entries, count, frontier, cp, valid := validateStore(args[2], ordinal)
				if valid && cp == args[4] {
					if request, valid := readLimited(args[3]); valid {
						claim, proof, _, _, _, _, valid := validateCandidateStore(args[2], request, entries)
						if valid {
							if next, newFrontier, valid := appendFrontier(count, frontier, admissionLeaf(claim, proof, request)); valid {
								ok = true
								output = fmt.Sprintf("PROPOSE claim=%x proof=%x checkpoint=%s frontier=%x\n", claim, proof, storeCheckpoint(next, newFrontier), encodeStoreState(next, newFrontier))
							}
						}
					}
				}
			}
		}
	case "--store-prepare":
		if len(args) == 8 {
			if ordinal, valid := parseCanonicalUint64(args[7]); valid {
				output, ok = prepareStore(args[2], args[3], args[4], args[5], args[6], ordinal)
			}
		}
	case "--store-warm":
		if len(args) == 6 {
			if ordinal, valid := parseCanonicalUint64(args[4]); valid && isCurrentCheckerView(args[2], "go", ordinal, args[5]) {
				if request, valid := readLimited(args[3]); valid {
					claim, proof, reads, valid := validateCandidateWarm(args[2], request, ordinal, args[5])
					if valid {
						ok = true
						output = fmt.Sprintf("ACCEPT claim=%x proof=%x mode=warm dependency_reads=%d proof_replays=0 corpus_nodes_loaded=%d\n", claim, proof, reads, reads)
					}
				}
			}
		}
	case "--store-rebuild", "--store-replay":
		if len(args) == 6 {
			if ordinal, valid := parseCanonicalUint64(args[4]); valid {
				output, ok = reconstructStore(args[2], args[3], ordinal, command == "--store-replay", args[5])
			}
		}
	}
	if !ok {
		reject()
	}
	fmt.Print(output)
	return true
}

func main() {
	if storeDispatch(os.Args) {
		return
	}
	if len(os.Args) == 5 && os.Args[1] == "--propose" {
		candidate, err := os.Open(os.Args[2])
		if err != nil {
			reject()
		}
		defer candidate.Close()
		b, err := io.ReadAll(io.LimitReader(candidate, maxProofBytes+1))
		if err != nil || len(b) > maxProofBytes {
			reject()
		}
		count, frontier, ok := readCorpusState(os.Args[3], os.Args[4])
		if !ok {
			reject()
		}
		claim, proof, ok := candidateIDs(b)
		if !ok {
			reject()
		}
		var claimID, proofID [32]byte
		cb, _ := hex.DecodeString(claim)
		pb, _ := hex.DecodeString(proof)
		copy(claimID[:], cb)
		copy(proofID[:], pb)
		nextCount, frontier, ok := appendFrontier(count, frontier, admissionLeaf(claimID, proofID, b))
		if !ok {
			reject()
		}
		root := frontierRoot(frontier)
		fmt.Printf("PROPOSE claim=%s proof=%s checkpoint=sha256:%d:%x\n", claim, proof, nextCount, root)
		return
	}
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
	if bytes.HasPrefix(b, []byte{'W', 'R', 'F', 'M'}) {
		if !bytes.Equal(b, foundationManifest()) {
			reject()
		}
		fmt.Printf("FOUNDATION root=%s\n", identity("WRELA-FOUNDATION-ROOT-V1", b))
		return
	}
	if bytes.HasPrefix(b, []byte{'W', 'R', 'P', 'I'}) {
		reject()
	}
	if bytes.HasPrefix(b, []byte{'W', 'R', 'C', 'I'}) {
		claim, proof, ok := checkCorpusInput(b)
		if !ok {
			reject()
		}
		fmt.Printf("ACCEPT claim=%s proof=%s\n", identity("WRELA-CLAIM-ID-V1", claim), identity("WRELA-PROOF-ID-V1", proof))
		return
	}
	claim, ok := checkProof(b)
	if !ok {
		reject()
	}
	fmt.Printf("ACCEPT claim=%s proof=%s\n", identity("WRELA-CLAIM-ID-V1", claim), identity("WRELA-PROOF-ID-V1", b))
}
