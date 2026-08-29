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

func term(data []byte, depth uint32) bool {
	tag, payload, used, ok := node(data)
	return ok && used == len(data) && tag == 1 && len(payload) == 4 && binary.BigEndian.Uint32(payload) < depth
}

func formula(data []byte, depth uint32, nesting int) bool {
	if nesting > 64 {
		return false
	}
	tag, payload, used, ok := node(data)
	if !ok || used != len(data) {
		return false
	}
	switch tag {
	case 2, 3:
		_, _, leftN, leftOK := node(payload)
		return leftOK && term(payload[:leftN], depth) && term(payload[leftN:], depth)
	case 4:
		return len(payload) == 0
	case 5:
		_, _, leftN, leftOK := node(payload)
		return leftOK && formula(payload[:leftN], depth, nesting+1) && formula(payload[leftN:], depth, nesting+1)
	case 6:
		return formula(payload, depth+1, nesting+1)
	default:
		return false
	}
}

type checkedStep struct {
	judgment []byte
	depth    uint32
	rule     byte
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
	if !ok || !formula(payload[:claimN], 0, 0) || len(payload) < claimN+4 {
		return nil, false
	}
	claim := payload[:claimN]
	count := binary.BigEndian.Uint32(payload[claimN : claimN+4])
	if count == 0 || count > 65536 {
		return nil, false
	}
	rest := payload[claimN+4:]
	steps := make([]checkedStep, 0, count)
	for i := uint32(0); i < count; i++ {
		rule, body, used, found := node(rest)
		if !found {
			return nil, false
		}
		rest = rest[used:]
		switch rule {
		case 1:
			if len(body) < 4 || binary.BigEndian.Uint32(body[:4]) != 1 || !term(body[4:], 1) {
				return nil, false
			}
			encodedJudgment := append([]byte{3, 0, 0, 0, byte(2 * len(body[4:]))}, body[4:]...)
			encodedJudgment = append(encodedJudgment, body[4:]...)
			steps = append(steps, checkedStep{encodedJudgment, 1, 1})
		case 2:
			if len(body) != 4 {
				return nil, false
			}
			p := binary.BigEndian.Uint32(body)
			if p >= i || steps[p].rule != 1 || steps[p].depth != 1 {
				return nil, false
			}
			prior := steps[p].judgment
			encodedJudgment := make([]byte, 5, 5+len(prior))
			encodedJudgment[0] = 6
			binary.BigEndian.PutUint32(encodedJudgment[1:], uint32(len(prior)))
			encodedJudgment = append(encodedJudgment, prior...)
			steps = append(steps, checkedStep{encodedJudgment, 0, 2})
		default:
			return nil, false
		}
	}
	if len(rest) != 0 || !bytes.Equal(steps[len(steps)-1].judgment, claim) {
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
