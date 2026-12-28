import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  AddressLookupTableAccount, ComputeBudgetProgram, Connection, Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction,
} from '@solana/web3.js'
import {
  ACCOUNT_SIZE, AccountLayout, AuthorityType, NATIVE_MINT, TOKEN_PROGRAM_ID, createApproveCheckedInstruction, createApproveInstruction, createAssociatedTokenAccountIdempotentInstruction,
  createBurnInstruction, createCloseAccountInstruction, createSetAuthorityInstruction, createTransferCheckedInstruction, createTransferInstruction,
} from '@solana/spl-token'
import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { afterAll, beforeEach, describe, expect, test, vi } from 'vitest'

// Transactions somebody else built. The real ones below were recorded on
// 2026-12-22: Jupiter's from GET https://api.jup.ag/swap/v2/order, the packs
// from the devnet pack API for a throwaway wallet. None was signed or sent.

const DATA = mkdtempSync(path.join(tmpdir(), 'ploot-foreign-'))
Object.assign(process.env, { DATA_DIR: DATA, CHAIN_MODE: 'demo', AI_MODE: 'demo', SITE_URL: 'http://localhost:3104', TREASURY_SEED: '', OPS_WALLET: '' })

const { db, get, run } = await import('../src/lib/server/db')
const { closeIntent } = await import('../src/lib/server/chain/intents')
const F = await import('../src/lib/server/chain/foreign')
const { transactionReader } = await import('../src/lib/server/chain/read')
const { CARD_COLLECTIONS, ChainError, chain, packNetwork } = await import('../src/lib/server/chain')
type Promised = import('../src/lib/server/chain').ForeignPromise

const GACHA = 'GachaNgyXTU3zFogQ8Z5jR2BLXs8215X2AtEH18VxJq3'
const MAINNET = { usdc: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', wallet: GACHA }
const REAL = {
  jupiterz: {
    solIn: 440_000_000n, usdcMin: 25_288_331n,
    tx: 'AgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAIABwzrpFWAL2U/uc2RUIL+toaKEFIkFJBxYx9LUebJ7hnlLud71hNwnx/P2MtkMWPpufVol1UMbaqjUg49GQh2vvz+btledc0qE4Tk6HTSPr8Vv+DddqVu/UYArVbwiruTKsGiGK+ohtcS+pbg4utD3VdJNNGWssN9L3OIKjWagkZ6JrRlmLExWVGoedg0hIcp1OXnzRLoyQAas9eXDuhNa6QPAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADBkZv5SEXMv/srbpyw5vnvIzlu8X3EmssQ5s6QAAAAAabiFf+q4GE+2h/Y0YYwDXaxDncGus7VZig8AAAAAABBt324ddloZPZy+FGzut5rBy0he1fWzeROoz1hX7/AKlKWEn7cqO76R/cWw5qV/Y8Why0WyBnpu0MrNNjlcihAoyXJY9OJInxuz0QKRSODYMLWhOZ2v8QhASOe9jb6fhZxvp6877brTo9ZfNqq8l0MbG75MLS9uDkfKYCA0UvXWFfqZJGuHClfUgsOUOhSEIlMwF5OiVYQoGjc7vJcBAGLAQGAAkDYUIAAAAAAAAGAAUCfz8AAAoGAQQBCwUIAQEJCwEACQMEAgcICwgFJahgt6NcCiigAN45GgAAAACL3oEBAAAAAOHQKmsAAAAAAgAAAAAA',
  },
  metis: {
    solIn: 180_000_000n, usdcMin: 10_333_478n,
    tx: 'AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAQAFCed71hNwnx/P2MtkMWPpufVol1UMbaqjUg49GQh2vvz+TmcQu+yY4qsMaYOxJW7l5c85ImIx3MeN6fUU1Rpugbq0ZZixMVlRqHnYNISHKdTl580S6MkAGrPXlw7oTWukD8rRhFEw4romrtIZSn9cDZBgaaU7M0RjQyuFTQjbgMrnAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACMlyWPTiSJ8bs9ECkUjg2DC1oTmdr/EIQEjnvY2+n4WQMGRm/lIRcy/+ytunLDm+e8jOW7xfcSayxDmzpAAAAABHnVW/IxwG7udMVuzmgVB/2xst6j9I5RArHNola8E48G3fbh12Whk9nL4UbO63msHLSF7V9bN5E6jPWFfv8AqWWwjy5G6huul+LPhSmIkVo9ZA90jFnMqAeNttn8gcfvBwYABQLAXBUABgAJAyCSDAAAAAAABQYAAwAoBAgBAQQCAAMMAgAAAACVugoAAAAACAEDAREHTQADAiglCAgHJAcMIAALCQoDAQgIKCEjJgccHy0qAAMBDREoIQgIIiwrDg8QIx8eCBkdGhsDAQAyAC4SAQIYFRcIKSIhJS8UFhMwMQcnUrtk+swxxK8UAJW6CgAAAADK6Z0AAAAAAA8AAgAAAAIAAACSAwAAABUBECcAABfQMTHk3+PlGc4PAAAMAAIAAAAAAAMAAAAADAQQJwABnBAnAQIIAwMAAAEJBRNDi3nj5c/nn+1VmcD4r8PKJYSZjUIHYRrPPLnZM7GeA4SJEwiKIySLhYefFCm/lQcqT78E33F1k+c4vMwhJygVwkcagNn59VWw1IQlASYGACitAhcVZXwpUJV/XXOTdPtkdy6MAlmXSrKV8NzuwFzhlJHwhA4FXGdSXlEETVVLUN3pWlXJNWQ2xAUxVSBUGBpXdtJH9uUIa+tfx427qEE3Bz4xND02N0AFOT8wMzwEcqhoZ0u4uc6n97OsIDPKzTv7PPL8Jq1uZopSAbEVyQNVWlsA',
  },
  dflow: {
    solIn: 180_000_000n, usdcMin: 10_334_563n,
    tx: 'AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAQADB+d71hNwnx/P2MtkMWPpufVol1UMbaqjUg49GQh2vvz+GudJein6k4Mixte3sRH53StZpiU5XEAzdrmn0B6JcQS0ZZixMVlRqHnYNISHKdTl580S6MkAGrPXlw7oTWukD8rRhFEw4romrtIZSn9cDZBgaaU7M0RjQyuFTQjbgMrnAwZGb+UhFzL/7K26csOb57yM5bvF9xJrLEObOkAAAAC140oU4rxzSGkO4fWvXe7WVThAo22quGCwUGBzvcA8EArxw0MhiMo6Y1E1oToYlRrOvSnmrC7tOPkebdGyOzxXqWnE+fa5fcHtOkvRXRH9HdWUwiv/qAHvk+Kb7NO5B2UEBAAFAs0QAgAEAAkDECcAAAAAAAAFBgADFRcSDxAvPpusg80lyQCVugoAAAAABSEXEg8AEQUFFhgFBQMBAAYAAwIVFBYTCAkHEBkNCgsMDhp/+MaekeF1h8gEAAAAJVmKf5yzvYfG0dzSgimtMcp8eE/rrX1OGWhIjz3JKgzhnKjOHk7oXktowjcPUZiuXATskZ9jss6Fj0w7+N2pWgTUMeQcAABePJMAAAAjoIwAAAAAAAAtHwIAAAAICWAIugoAAAAAAwnunQAAAAAADwAAAAMUBKi1SqmijBtBAv30YolzjBxEi1EXjDrJG8jr9Yv6+gALAK4KBy2+vQEFBiZ0/Izspvfv9ZzgfaOUOoRldGH4QU9TaknxskDRFiKiawMSChEA5/ZBVPFDc6MnqlZldOclDSP2jLECXz9Pp/vCPqDMew8FurO0t7gBtg==',
  },
  okx: {
    solIn: 180_000_000n, usdcMin: 10_335_284n,
    tx: 'AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAQAHC+d71hNwnx/P2MtkMWPpufVol1UMbaqjUg49GQh2vvz+H9RsYXp41YrTtfB/VqrENVYdGHG6rtaCOqWfAPswrbi0ZZixMVlRqHnYNISHKdTl580S6MkAGrPXlw7oTWukD8rRhFEw4romrtIZSn9cDZBgaaU7M0RjQyuFTQjbgMrnAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABCMmqjuj4baZa6wj/wjvwCi4TFlSGttZeswsWAAuSha4yXJY9OJInxuz0QKRSODYMLWhOZ2v8QhASOe9jb6fhZAwZGb+UhFzL/7K26csOb57yM5bvF9xJrLEObOkAAAAAK8cNDIYjKOmNRNaE6GJUazr0p5qwu7Tj5Hm3Rsjs8VwxCm9fBj1D4FW2a/Bzd5y32aNmrO+yva1cNV2ZkWtnIBt324ddloZPZy+FGzut5rBy0he1fWzeROoz1hX7/AKke5ld4RQPZJJWQgHWtghOhvnUZQb7utQmjCS4eqGJ4AwgHAAUC8t0BAAcACQPXlQQAAAAAAAYGAAMAFgQKAQEEAgADDAIAAAAAlboKAAAAAAoBAwERBgYAAgATBAoBAQkhAAMCFhMBCQ8QDgoKBgQYCRIPEA4RDBQWEw0LCgoXFQUIMaopVbGEUB819OerOwAAAABgCLoKAAAAANvwnQAAAAAADwABAAAAfBAnAUANA4AAAAAKAwMAAAEJAi5gA/tCNR7RQZB2w2oCwJ1uCAIA8kjhUyE4wcuXC5JAAz46Owc8QRE/PR9A5rSZEDx1cIcUaP7BQ2Z71SseKrTMowhiE8x5GH98VY4DAwECAXA=',
  },
  // /build itself says 25_163_064: it rounds the minimum up, /order rounds it down. We round down.
  build: {
    solIn: 440_000_000n, usdcMin: 25_163_063n,
    tx: 'AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAQAHDud71hNwnx/P2MtkMWPpufVol1UMbaqjUg49GQh2vvz+ytGEUTDiuiau0hlKf1wNkGBppTszRGNDK4VNCNuAyue0ZZixMVlRqHnYNISHKdTl580S6MkAGrPXlw7oTWukD1jvZ3+1Y15kc3JLcOFrZAVUA06kehx7P82IhTxBXTJUC0gHT3W46jBpye0/BrwyGXgq5M2OXJ03SYJWsZhLnVCePTHQ/v8lLvMlOM2qFesOHgEPcl8kvbhzgA64yePyXxpVPH40XStCMv1cHaBOPPCWVy1t7Je/ojbGLuOhx204AwZGb+UhFzL/7K26csOb57yM5bvF9xJrLEObOkAAAACMlyWPTiSJ8bs9ECkUjg2DC1oTmdr/EIQEjnvY2+n4WQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABt324ddloZPZy+FGzut5rBy0he1fWzeROoz1hX7/AKkEedVb8jHAbu50xW7OaBUH/bGy3qP0jlECsc2iVrwTjzq4kD+3NcqxxnxZr0hX7fYbCvgypQp8WeMhkZ4OyKm8tD/6J/XX9kp0wJsfKVh53ksJqzbfyd1RSzIap7OM5eikhSpRqH+DW9vpSqowuKv1m+LuHwN1mRSYme3vsDEyOAcHAAkD5hIAAAAAAAAIBgABACQJCgEBCQIAAQwCAAAAAN45GgAAAAAKAQEBEQgGAAIAJQkKAQELRAwAAQMEAiQlCgoNCzAVFhcYAwQkJRkwDAoKMTAaGwULJgwnHAMGHR4fCiAhIiMLKAwpDgYEDxARCiorLCUtEhMULi8LMtGYU5N8/tjpBADeORoAAAAAJ+OBAQAAAAAyAAAAAAADAAAAJqAiAAMacAQAApwQJwIDCgMBAAABCQPd6VpVyTVkNsQFMVUgVBgaV3bSR/blCGvrX8eNu6hBNwc+QD03NDYxDAQ1GR08OSYyLj8wM5w5tiyeh1sjSBUC6nf+hwo/ZPtfz4kMyiqg6L9oQs1PB7CvsbSytbMCenhuW6YSdaLD8EaFZ+4DV/edOefuw2FVoFHsGG68nPuNDQizsrTTsdTS2gA=',
  },
}
/** The places of the three tables that the /build answer really uses, with what stands there. */
const BUILD_TABLES: Record<string, Record<number, string>> = {
  FwFUpbw1uxhE2T8RQN3dhW7wvWj4dHAkV5gt39qt79E6: { 4: 'So11111111111111111111111111111111111111112', 25: 'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK', 29: '9iFER3bpjf1PTTCQCfTRu17EJgvsxo9pVyA9QWwEuX4x', 38: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', 46: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', 48: 'Dpw1EAVrSB1ibxiDQyTAW6Zip3J4Btk2x4SgApQCeFbX', 49: '45HT9JFxtNEEKAQ9abyCSf663eZfMAzxUtq2ppsnkKBo', 50: 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', 51: 'HT2PLQBcG5EiCcNSaMHAjSgd9F98ecpATbk4Sk5oYuM', 52: '5ipEofiHQt2z9EXBZZMbMLcgeD6SFRFGKfQgfo65PKCc', 53: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 54: '8vdCZ5Ks2TcgAfJjE7q9RKdBt1A9dWPM7fKQPFaC3Z3E', 55: 'EWXF1h46ahk9i4c768wRCxxWjR7eEDs3PAvFwms95hqf', 57: '96FHuHDcv9FL55qhoBoUGAmxZg9XM47fBM3t2vdefGW2', 60: 'REALQqNEomY6cQGZJUGwywTBD2UmDT32rZcNnfxQ5N2', 61: '6nMF76wKdFZaE78eRRDcNikVw1jMKMC4zoj7ibq1N25f', 62: '23XoPQqGw9WMsLoqTu8HMzJLD6RnXsufbKyWPLJywsCT', 63: 'AsotAq6Hb5KW6bAExHq2hJctDNuErLEjaVSaR4yJ5WEj', 64: 'J9WJF4NbJwio4DiKiTGsb7uDnxbruWjEVkj7M6bLhCRa' },
  BWqeCL3jhDKqk94uLUaBmWSjKaXvgY1mrFw5gBH9gXxA: { 120: 'D1ZN9Wj1fRSUQfCjhvnu1hqDMT7hzjzBBpi12nVniYD6', 122: 'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo', 175: '8kxVMDwHUFUmVmQCPT1jSdmcNcvovUABeV8G8D4PhPmS', 176: 'HcCbiQqc55uHtP2MJu7BYdVPi9s4j45R4zXcwRmJgCXX', 177: 'GUFHzq2kxLpcx35vVBzR5a6owJ5Qqo5U8FXVA4JJKqV7', 178: 'BfdXW4vZbRbuzvS4Utjs9YNJEntwPvw5nkjTjMr7Pexa', 179: 'H9vdcFFuC4gCeesHTh9z3W5xnuQgEKYD8dsaAk2eY4ZF', 180: '4tjbbf12miEKCE7Er5zkaXzbG1VkPL1cuzY3FK4AgMBT', 181: 'AUPy1s4MZoH29di5fdHdq4ZnHRfzVDuq5Px7g7PvPgSK' },
  '8RnuH8LaLPSAdBxSWYvL1zReznmtXwPJQsaHVvM8xsUY': { 177: 'BtWQqsst1pN94n7Xp4dDdpAEzM73w3U5Q5tic1khac1v', 178: 'AbcuyoPeYnddzFoFQudsiFka8qd6tTwvLgxwtpTKTpKC', 179: '3nMFwZXwY1s1M5s8vYAHqd4wGs4iSxXE4LRoUMMYqEgF', 180: '2n6fxuD6PA5NYgEnXXYMh2iWD1JBJ1LGf76kFJAayZmX', 210: '3EbWKyDqJBFa9dNFr1LKk9tU2y44vH4SNAmrxmWVSgGf', 211: 'Cqb16WaM7dDDP8koxYASDJLWgan4STDB1R3LiSH8r3GR', 212: '2ncinnTcJxbZ1nUHavBVJ3Ap3R4CE7p2LJ6Jtpd1vLzd', 218: 'EcUR6oq39Jp8CsrVu5NdsVfPVxvpRgfGKiHUy87AFu4v' },
}
const PLAYER = '96zEHsRnA5bcM62ZThvGij2UWbuD9UkQc94iKbvjVmqU'
const PACKS = [
  {
    usdc: 50_000_000n, memo: 'cc-a3588368-d876-4423-8693-0cc1abdf130f:open:v22557:c9cfa2f6d154942c867df8efec7a30df65ad97da2d62c6d139713c2c9878692be',
    tx: 'ArX26Qjt8Yr0KJpk5cJGEWj61hjujAQOWTmd2jBqBZl0bmX1tnKTxwRtN2AFOIUHUfQ0q11W3eblGIlaTYH5OwwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgEECIakCFBHeIP62Wfd1yRpn2NSJu3WGlYaXwdBjxcDWn9/eGYb0X5NLnGNKhcb6VP+PiucsRMUUmYaC3UeFfpbGMt/LRy7KpYTz3xzEH7Z5ZuyXLdQy82fbyK8F4zfpFdYmt3M2NqIpXsL1wYObfOlODo0p7J9TMHL2JxcVpOZUh4lAwZGb+UhFzL/7K26csOb57yM5bvF9xJrLEObOkAAAADpKDlVCWX/1NZKyq9G1F33MY5bT1fJDEh9YGJdgpuDewVKU1qZKSEGTSTocWDaOHx8NbXdvJK7geQfqEBBBUSNBt324ddloZPZy+FGzut5rBy0he1fWzeROoz1hX7/AKnIYeoD9x3in1QZJawxPPCjr0PYZi5OsOaMt0NgIbKdZQQEAAUCgDgBAAYAdWNjLWEzNTg4MzY4LWQ4NzYtNDQyMy04NjkzLTBjYzFhYmRmMTMwZjpvcGVuOnYyMjU1NzpjOWNmYTJmNmQxNTQ5NDJjODY3ZGY4ZWZlYzdhMzBkZjY1YWQ5N2RhMmQ2MmM2ZDEzOTcxM2MyYzk4Nzg2OTJiZQcFAwUCAQEKDIDw+gIAAAAABgQACQMgTgAAAAAAAA==',
  },
  {
    usdc: 250_000_000n, memo: 'cc-25323bf9-c160-4ea1-95fa-1bc997e14386:open:v22584:c966f640139af7795479482af44d572d58f000038d23eccc199df329615c8a66a',
    tx: 'AowfSBsMHwZIhq2CIRy1wQMTcINIFsrCPIsq5m8p3+YHJHUdshHTSVFfiNvZzgGOMuS+OSNS/hMPYy3XbPzc+wYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgEECIakCFBHeIP62Wfd1yRpn2NSJu3WGlYaXwdBjxcDWn9/eGYb0X5NLnGNKhcb6VP+PiucsRMUUmYaC3UeFfpbGMt/LRy7KpYTz3xzEH7Z5ZuyXLdQy82fbyK8F4zfpFdYmt3M2NqIpXsL1wYObfOlODo0p7J9TMHL2JxcVpOZUh4lAwZGb+UhFzL/7K26csOb57yM5bvF9xJrLEObOkAAAADpKDlVCWX/1NZKyq9G1F33MY5bT1fJDEh9YGJdgpuDewVKU1qZKSEGTSTocWDaOHx8NbXdvJK7geQfqEBBBUSNBt324ddloZPZy+FGzut5rBy0he1fWzeROoz1hX7/AKnIYeoD9x3in1QZJawxPPCjr0PYZi5OsOaMt0NgIbKdZQQEAAUCgDgBAAYAdWNjLTI1MzIzYmY5LWMxNjAtNGVhMS05NWZhLTFiYzk5N2UxNDM4NjpvcGVuOnYyMjU4NDpjOTY2ZjY0MDEzOWFmNzc5NTQ3OTQ4MmFmNDRkNTcyZDU4ZjAwMDAzOGQyM2VjY2MxOTlkZjMyOTYxNWM4YTY2YQcFAwUCAQEKDICy5g4AAAAABgQACQMgTgAAAAAAAA==',
  },
]

// ---- Building transactions ----------------------------------------------------

const PROMISE_USDC = 25_000_000n
const MEMO = 'cc-3b1c:open:v1:cafe'
const memoProgram = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr')
const fillProgram = new PublicKey('61DFfeTKM7trxYcPQCM78bJ794ddZprZpAwAnLiwTpYH')
const [player, shop, thief, maker] = [Keypair.generate(), Keypair.generate(), Keypair.generate(), Keypair.generate()]
const me = player.publicKey.toBase58()
const usdcMint = Keypair.generate().publicKey
const net = { usdc: usdcMint.toBase58(), wallet: shop.publicKey.toBase58() }
const purse = (who: PublicKey, mint = usdcMint) => new PublicKey(F.usdcAccount(who.toBase58(), mint.toBase58()))
const hash = () => Keypair.generate().publicKey.toBase58()
const memo = (text: string, signer?: PublicKey) => new TransactionInstruction({ programId: memoProgram, keys: signer ? [{ pubkey: signer, isSigner: true, isWritable: false }] : [], data: Buffer.from(text) })
const b64 = (t: VersionedTransaction | Uint8Array) => Buffer.from(t instanceof Uint8Array ? t : t.serialize()).toString('base64')

const transfer = (o: { from?: PublicKey; to?: PublicKey; mint?: PublicKey; amount?: bigint; owner?: PublicKey } = {}) =>
  createTransferCheckedInstruction(o.from ?? purse(player.publicKey), o.mint ?? usdcMint, o.to ?? purse(shop.publicKey), o.owner ?? player.publicKey, o.amount ?? PROMISE_USDC, 6)

interface Shape { list?: TransactionInstruction[]; payer?: Keypair; sign?: Keypair[]; blockhash?: string; tables?: AddressLookupTableAccount[]; v0?: boolean; price?: bigint }
/** Shaped like a real pack payment: the shop pays the fee and has signed, the player has not. */
function pack({ list = [memo(MEMO), transfer()], payer = shop, sign = [shop], blockhash = hash(), tables, v0, price = 20_000n }: Shape = {}) {
  const m = new TransactionMessage({
    payerKey: payer.publicKey, recentBlockhash: blockhash,
    instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 80_000 }), ...list, ComputeBudgetProgram.setComputeUnitPrice({ microLamports: price })],
  })
  const t = new VersionedTransaction(tables || v0 ? m.compileToV0Message(tables) : m.compileToLegacyMessage())
  t.sign(sign)
  return t
}
const pay: Promised = { step: 'pay', usdc: PROMISE_USDC, memo: MEMO }
const check = (t: VersionedTransaction | string, tables: AddressLookupTableAccount[] = [], p: Promised = pay, wallet = me, n = net) =>
  () => F.checkForeign(Buffer.from(typeof t === 'string' ? t : b64(t), 'base64'), wallet, p, n, tables)
const table = (addresses: PublicKey[], key = Keypair.generate().publicKey) =>
  new AddressLookupTableAccount({ key, state: { deactivationSlot: 2n ** 64n - 1n, lastExtendedSlot: 0, lastExtendedSlotStartIndex: 0, addresses } })
const code = (p: Promise<unknown>) => p.then(() => 'accepted', (e: { code?: string }) => e.code)

afterAll(() => {
  vi.unstubAllGlobals()
  db().close()
  rmSync(DATA, { recursive: true, force: true })
})

// ---- Real transactions ------------------------------------------------------------

describe('real transactions', () => {
  test('the receiver we work out is the one in Collector Crypt\'s docs', () => {
    expect(F.usdcAccount(MAINNET.wallet, MAINNET.usdc)).toBe('D9CEogjHA6CpS12F8St9zpSco7pQKJB5uR1RqDsuzQZk')
  })

  test.each(PACKS)('a pack for $usdc from the devnet API passes, and only for its own price, note and wallet', ({ usdc, memo, tx }) => {
    const p: Promised = { step: 'pay', usdc, memo }
    const c = check(tx, [], p, PLAYER, packNetwork())()
    expect(c).toMatchObject({ fee: 0n, signers: [packNetwork().wallet, PLAYER] })
    expect(check(tx, [], { ...p, usdc: usdc - 1n }, PLAYER, packNetwork())).toThrow(/instead of/)
    expect(check(tx, [], { ...p, memo: memo.replace(':v', ':w') }, PLAYER, packNetwork())).toThrow(/note/)
    expect(check(tx, [], p, me, packNetwork())).toThrow(/different wallet/)
    expect(check(tx, [], p, PLAYER, MAINNET)).toThrow(/signature from/)
  })

  /** The contents of these tables were not recorded. Only the token of an account being opened matters, and that can only be one thing. */
  function standIn(tx: string): AddressLookupTableAccount[] {
    const m = VersionedTransaction.deserialize(Buffer.from(tx, 'base64')).message
    const keys = m.staticAccountKeys.map(String)
    const places = [...m.addressTableLookups.flatMap((l) => l.writableIndexes.map((i) => [l.accountKey, i] as const)), ...m.addressTableLookups.flatMap((l) => l.readonlyIndexes.map((i) => [l.accountKey, i] as const))]
    const known = new Map<string, PublicKey>()
    for (const i of m.compiledInstructions) {
      if (!keys[i.programIdIndex]!.startsWith('ATokenGP')) continue
      const place = places[i.accountKeyIndexes[3]! - keys.length]
      const mint = keys[i.accountKeyIndexes[1]!] === F.usdcAccount(GACHA, NATIVE_MINT.toBase58()) ? NATIVE_MINT : new PublicKey(MAINNET.usdc)
      if (place) known.set(`${place[0]}:${place[1]}`, mint)
    }
    return m.addressTableLookups.map((l) => table(Array.from({ length: 256 }, (_, i) => known.get(`${l.accountKey}:${i}`) ?? Keypair.generate().publicKey), l.accountKey))
  }
  const buildTables = () => Object.entries(BUILD_TABLES).map(([key, used]) =>
    table(Array.from({ length: 256 }, (_, i) => (used[i] ? new PublicKey(used[i]!) : Keypair.generate().publicKey)), new PublicKey(key)))

  test.each(Object.entries(REAL))('a Jupiter swap by %s passes with exactly the quoted numbers and not one unit off', (name, { solIn, usdcMin, tx }) => {
    const tables = name === 'build' ? buildTables() : standIn(tx)
    const p: Promised = { step: 'swap', solIn, solMax: solIn + 5_000_000n, usdcMin }
    const c = check(tx, tables, p, GACHA, MAINNET)()
    expect(c.signers).toContain(GACHA)
    expect(c.fee > 0n).toBe(name !== 'jupiterz')
    expect(check(tx, tables, { ...p, usdcMin: usdcMin + 1n }, GACHA, MAINNET)).toThrow(/only guarantees/)
    expect(check(tx, tables, { ...p, solIn: solIn - 1n }, GACHA, MAINNET)).toThrow(/it sells/)
    expect(check(tx, tables, p, me, MAINNET)).toThrow(/different wallet/)
    if (tables.length) expect(check(tx, [], p, GACHA, MAINNET)).toThrow(/address table that does not exist/)
  })

  test('a real swap with one thing changed is refused', () => {
    const { solIn, usdcMin, tx } = REAL.build
    const tables = buildTables()
    const p: Promised = { step: 'swap', solIn, solMax: solIn + 5_000_000n, usdcMin }
    const g = new PublicKey(GACHA)
    const wsol = purse(g, NATIVE_MINT)
    const change = (fn: (list: TransactionInstruction[]) => TransactionInstruction[]) => {
      const m = TransactionMessage.decompile(VersionedTransaction.deserialize(Buffer.from(tx, 'base64')).message, { addressLookupTableAccounts: tables })
      return check(new VersionedTransaction(new TransactionMessage({ ...m, instructions: fn(m.instructions) }).compileToV0Message(tables)), tables, p, GACHA, MAINNET)
    }
    const swapAt = (l: TransactionInstruction[]) => l.findIndex((i) => i.programId.toBase58().startsWith('JUP6'))
    expect(change((l) => l)).not.toThrow()
    expect(change((l) => l.with(-1, createCloseAccountInstruction(wsol, thief.publicKey, g)))).toThrow(/closes an account/)
    expect(change((l) => [...l, createCloseAccountInstruction(purse(g, new PublicKey(MAINNET.usdc)), g, g)])).toThrow(/closes an account/)
    expect(change((l) => [...l, SystemProgram.transfer({ fromPubkey: g, toPubkey: thief.publicKey, lamports: 1 })])).toThrow(/sends SOL to somebody else/)
    expect(change((l) => [...l, SystemProgram.transfer({ fromPubkey: g, toPubkey: wsol, lamports: 1 })])).toThrow(/it sells/)
    expect(change((l) => [...l, SystemProgram.assign({ accountPubkey: g, programId: thief.publicKey })])).toThrow(/changes your wallet/)
    expect(change((l) => [...l, createApproveInstruction(purse(g, new PublicKey(MAINNET.usdc)), thief.publicKey, g, 1n)])).toThrow(/somebody else spend/)
    const opens = (owner: PublicKey, mint: PublicKey) => createAssociatedTokenAccountIdempotentInstruction(g, purse(owner, mint), owner, mint)
    expect(change((l) => [...l, opens(thief.publicKey, new PublicKey(MAINNET.usdc))])).toThrow(/opens an account that is not yours/)
    expect(change((l) => [...l, opens(g, usdcMint)])).toThrow(/opens an account that is not yours/)
    expect(change((l) => [...l, l[swapAt(l)]!])).toThrow(/more than once/)
    expect(change((l) => l.toSpliced(swapAt(l), 1))).toThrow(/no swap/)
    expect(change((l) => [...l, new TransactionInstruction({ programId: thief.publicKey, keys: [], data: Buffer.alloc(8) })])).toThrow(/does not belong here/)
    expect(change((l) => l.map((i, n) => (n === swapAt(l) ? new TransactionInstruction({ ...i, data: Buffer.concat([Buffer.alloc(8, 7), i.data.subarray(8)]) }) : i)))).toThrow(/cannot check yet/)
    const greedy = Buffer.from(TransactionMessage.decompile(VersionedTransaction.deserialize(Buffer.from(tx, 'base64')).message, { addressLookupTableAccounts: tables }).instructions.find((i) => i.programId.toBase58().startsWith('JUP6'))!.data)
    greedy.writeUInt16LE(9_999, 25)
    expect(change((l) => l.map((i, n) => (n === swapAt(l) ? new TransactionInstruction({ ...i, data: greedy }) : i)))).toThrow(/only guarantees/)
  })
})

// ---- Hostile payments ----------------------------------------------------------------

describe('a pack payment', () => {
  const tokens = purse(player.publicKey)
  const stranger = thief.publicKey

  test('passes when it is right: old and new format, either side paying the fee', () => {
    expect(check(pack())()).toMatchObject({ fee: 0n })
    expect(check(pack({ v0: true }))).not.toThrow()
    expect(check(pack({ payer: player, sign: [] }))()).toMatchObject({ fee: 6_600n })
    expect(check(pack({ list: [memo(MEMO), createTransferInstruction(tokens, purse(shop.publicKey), player.publicKey, PROMISE_USDC)] }))).not.toThrow()
  })

  test.each<[string, Shape, RegExp]>([
    ['a second transfer behind the right one', { list: [memo(MEMO), transfer(), transfer({ to: purse(stranger) })] }, /pays more than once/],
    ['another receiver', { list: [memo(MEMO), transfer({ to: purse(stranger) })] }, /different receiver/],
    ['a different token', { list: [memo(MEMO), transfer({ mint: stranger })] }, /different token/],
    ['one unit more', { list: [memo(MEMO), transfer({ amount: PROMISE_USDC + 1n })] }, /asks for 25\.000001 USDC instead of 25 USDC/],
    ['one unit less', { list: [memo(MEMO), transfer({ amount: PROMISE_USDC - 1n })] }, /instead of 25 USDC/],
    ['a changed note', { list: [memo(`${MEMO} `), transfer()] }, /note does not belong/],
    ['no note', { list: [transfer()] }, /does not say which pack/],
    ['two notes', { list: [memo(MEMO), memo(MEMO), transfer()] }, /more than one note/],
    ['no payment', { list: [memo(MEMO, player.publicKey)] }, /contains no payment/],
    ['money from another account', { list: [memo(MEMO), transfer({ from: purse(stranger) })] }, /takes the money from a different account/],
    ['a transfer the shop approves instead of the player', { list: [memo(MEMO, player.publicKey), transfer({ owner: shop.publicKey })] }, /approved by a different wallet/],
    ['a new owner for the account', { list: [memo(MEMO), transfer(), createSetAuthorityInstruction(tokens, player.publicKey, AuthorityType.AccountOwner, stranger)] }, /changes who controls/],
    ['an approval', { list: [memo(MEMO), transfer(), createApproveInstruction(tokens, stranger, player.publicKey, 1n)] }, /lets somebody else spend/],
    ['a checked approval', { list: [memo(MEMO), transfer(), createApproveCheckedInstruction(tokens, usdcMint, stranger, player.publicKey, 1n, 6)] }, /lets somebody else spend/],
    ['a closed account', { list: [memo(MEMO), transfer(), createCloseAccountInstruction(tokens, stranger, player.publicKey)] }, /closes an account/],
    ['burned tokens', { list: [memo(MEMO), transfer(), createBurnInstruction(tokens, usdcMint, player.publicKey, 1n)] }, /destroys tokens/],
    ['an unknown program', { list: [memo(MEMO), transfer(), new TransactionInstruction({ programId: stranger, keys: [], data: Buffer.from([1]) })] }, /program that does not belong here/],
    ['SOL on the side', { list: [memo(MEMO), transfer(), SystemProgram.transfer({ fromPubkey: player.publicKey, toPubkey: stranger, lamports: 1 })] }, /program that does not belong here/],
    ['a durable nonce', { list: [SystemProgram.nonceAdvance({ noncePubkey: stranger, authorizedPubkey: player.publicKey }), memo(MEMO), transfer()] }, /no time limit/],
    ['a stranger who also has to sign', { payer: thief, sign: [thief] }, /also needs a signature from/],
    ['a signature that is still missing', { sign: [] }, /still needs a signature/],
    ['a huge network fee', { payer: player, sign: [], price: 10n ** 9n }, /network fee could be 0\.080005 SOL/],
    ['two fee settings that disagree', { list: [ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1 }), memo(MEMO), transfer()] }, /unusual network fee/],
  ])('%s is refused', (_, shape, why) => {
    expect(check(pack(shape))).toThrow(why)
    expect(check(pack(shape))).toThrow(ChainError)
  })

  test('an address table is read from the chain, whatever it is said to hold', () => {
    const honest = table([purse(shop.publicKey), usdcMint])
    const t = pack({ tables: [honest] })
    expect(t.message.addressTableLookups).toHaveLength(1)
    expect(check(t, [honest])).not.toThrow()
    // The same bytes, but the chain says something else about that table.
    expect(check(t, [table([purse(stranger), usdcMint], honest.key)])).toThrow(/different receiver/)
    expect(check(t, [table([purse(shop.publicKey), stranger], honest.key)])).toThrow(/different token/)
    expect(check(t, [table([purse(shop.publicKey)], honest.key)])).toThrow(/empty place/)
    expect(check(t, [table([usdcMint, usdcMint], honest.key)])).toThrow(/same account twice/)
    expect(check(t)).toThrow(/does not exist/)
  })

  test('bytes that could be read in two ways are refused', () => {
    const raw = Buffer.from(b64(pack()), 'base64')
    expect(check(Buffer.concat([raw, Buffer.from([0])]).toString('base64'))).toThrow(/unusual way/)
    expect(check(raw.subarray(0, 200).toString('base64'))).toThrow(ChainError)
    expect(check('')).toThrow(/not a complete/)
    const wrongSignature = Buffer.from(raw)
    wrongSignature[10]! ^= 1
    expect(check(wrongSignature.toString('base64'))).toThrow(/signatures is wrong/)
    const v1 = Buffer.from(b64(pack({ v0: true })), 'base64')
    v1[1 + 2 * 64] = 0x81
    expect(check(v1.toString('base64'))).toThrow(/new kind of transaction/)
  })
})

describe('what the wallet returns', () => {
  const raw = Buffer.from(b64(pack({ blockhash: hash() })), 'base64')
  const signedBy = (bytes: Buffer, ...who: Keypair[]) => {
    const t = VersionedTransaction.deserialize(bytes)
    t.sign(who)
    return b64(t)
  }

  test('only the signature is taken, and everything else stays as we kept it', () => {
    const { signed, txid } = F.addSignature(raw, signedBy(raw, player), me)
    expect(signed.equals(Buffer.from(signedBy(raw, player), 'base64'))).toBe(true)
    expect(txid).toBe(bs58.encode(VersionedTransaction.deserialize(raw).signatures[0]!))
    // A wallet that drops the other signature does no harm.
    const dropped = VersionedTransaction.deserialize(Buffer.from(signedBy(raw, player), 'base64'))
    dropped.signatures[0] = new Uint8Array(64)
    expect(F.addSignature(raw, b64(dropped), me).signed.equals(signed)).toBe(true)
  })

  test('one changed byte is refused, with what changed', () => {
    const again = (o: Shape) => b64((() => { const t = pack({ blockhash: VersionedTransaction.deserialize(raw).message.recentBlockhash, sign: [shop, player], ...o }); return t })())
    const give = (given: string) => () => F.addSignature(raw, given, me)
    expect(give(again({}))).not.toThrow()
    expect(give(again({ blockhash: hash() }))).toThrow(/changed its time limit/)
    expect(give(again({ list: [memo(MEMO), transfer(), memo('guard')] }))).toThrow(/changed the number of steps/)
    expect(give(again({ list: [memo(MEMO), transfer({ to: purse(thief.publicKey) })] }))).toThrow(/changed what is in it/)
    expect(give(b64(raw))).toThrow(/did not sign/)
    const forged = VersionedTransaction.deserialize(raw)
    forged.signatures[1] = Uint8Array.from({ length: 64 }, () => 7)
    expect(give(b64(forged))).toThrow(/does not fit/)
    expect(give('nonsense')).toThrow(/not a signed transaction/)
  })
})

// ---- A small stand-in for the network ------------------------------------------------

interface Acc { owner: string; lamports: number; data: Buffer }
const SYSTEM = SystemProgram.programId.toBase58()
const TOKEN = TOKEN_PROGRAM_ID.toBase58()
const RENT = 2_039_280
const tokenData = (owner: PublicKey, mint: PublicKey, amount: bigint, delegate?: PublicKey, closer?: PublicKey) => {
  const d = Buffer.alloc(ACCOUNT_SIZE)
  AccountLayout.encode({
    mint, owner, amount, delegateOption: delegate ? 1 : 0, delegate: delegate ?? PublicKey.default, state: 1, isNativeOption: mint.equals(NATIVE_MINT) ? 1 : 0, isNative: 0n,
    delegatedAmount: delegate ? amount : 0n, closeAuthorityOption: closer ? 1 : 0, closeAuthority: closer ?? PublicKey.default,
  }, d)
  return d
}

/** Keeps accounts, runs payments and market maker swaps, and forgets or loses things when a test asks for it. */
class Net {
  accounts = new Map<string, Acc>()
  hashes = new Set<string>()
  height = 1000
  landed = new Map<string, { raw: Buffer; err: unknown; pre: Map<string, Acc>; post: Map<string, Acc>; slot: number; height: number; time: number }>()
  sent: string[] = []
  calls: string[] = []
  /** Transactions somebody else put on the player's list, newest first. All of them read like `other`. */
  dust: { signature: string; blockTime: number }[] = []
  other: { raw: Buffer; err: unknown; pre: Map<string, Acc>; post: Map<string, Acc>; slot: number; height: number; time: number } | null = null
  /** Fills the list with transactions, one every `seconds` up to now. */
  flood(count: number, seconds = 0.2) {
    this.other = { raw: Buffer.from(b64(pack({ sign: [shop] })), 'base64'), err: null, pre: this.accounts, post: this.accounts, slot: 1, height: 1, time: 0 }
    this.dust = Array.from({ length: count }, (_, i) => ({ signature: bs58.encode(nacl.randomBytes(64)), blockTime: Math.floor(Date.now() / 1000 - i * seconds) }))
  }
  /** drop: accepts a transaction and loses it. lag: this node is far behind. */
  drop = false
  lag = false
  /** What a program secretly does next to the promised thing. */
  twist: ((a: Map<string, Acc>) => void) | null = null

  give(owner: PublicKey, mint: PublicKey, amount: bigint) { this.accounts.set(purse(owner, mint).toBase58(), { owner: TOKEN, lamports: RENT, data: tokenData(owner, mint, amount) }) }
  fund(owner: PublicKey, lamports: number) { this.accounts.set(owner.toBase58(), { owner: SYSTEM, lamports, data: Buffer.alloc(0) }) }
  hash() { const h = hash(); this.hashes.add(h); return h }
  amount(owner: PublicKey, mint = usdcMint) { const a = this.accounts.get(purse(owner, mint).toBase58()); return a ? AccountLayout.decode(a.data).amount : 0n }

  private keys(m: VersionedTransaction['message']) {
    const loaded = m.addressTableLookups.map((l) => ({ l, t: AddressLookupTableAccount.deserialize(this.accounts.get(l.accountKey.toBase58())!.data) }))
    return [...m.staticAccountKeys, ...loaded.flatMap(({ l, t }) => l.writableIndexes.map((i) => t.addresses[i]!)), ...loaded.flatMap(({ l, t }) => l.readonlyIndexes.map((i) => t.addresses[i]!))].map(String)
  }
  private run(raw: Buffer, real: boolean): { err: unknown; state: Map<string, Acc> } {
    const m = VersionedTransaction.deserialize(raw).message
    const a = new Map([...this.accounts].map(([k, v]) => [k, { ...v, data: Buffer.from(v.data) }]))
    if (!this.hashes.has(m.recentBlockhash)) return { err: 'BlockhashNotFound', state: a }
    const keys = this.keys(m)
    const shift = (key: string, by: bigint) => {
      const acc = a.get(key)
      if (!acc) return false
      const amount = AccountLayout.decode(acc.data).amount + by
      if (amount < 0n) return false
      acc.data.writeBigUInt64LE(amount, 64)
      return true
    }
    const payer = a.get(keys[0]!)
    if (!payer || payer.lamports < 5000) return { err: 'InsufficientFundsForFee', state: a }
    payer.lamports -= 5000 * m.header.numRequiredSignatures
    for (const [index, i] of m.compiledInstructions.entries()) {
      const [program, acc, d] = [keys[i.programIdIndex]!, [...i.accountKeyIndexes].map((n) => keys[n]!), Buffer.from(i.data)]
      const fail = { err: { InstructionError: [index, { Custom: 1 }] }, state: a }
      if (program === TOKEN && d[0] === 12) {
        if (!shift(acc[0]!, -d.readBigUInt64LE(1)) || !shift(acc[2]!, d.readBigUInt64LE(1))) return fail
      } else if (program.startsWith('ATokenGP') && !a.has(acc[1]!)) {
        a.get(acc[0]!)!.lamports -= RENT
        a.set(acc[1]!, { owner: TOKEN, lamports: RENT, data: tokenData(new PublicKey(acc[2]!), new PublicKey(acc[3]!), 0n) })
      } else if (program === fillProgram.toBase58()) {
        const [sells, pays] = [d.readBigUInt64LE(8), d.readBigUInt64LE(16)]
        a.get(acc[0]!)!.lamports -= Number(sells)
        a.get(acc[1]!)!.lamports += Number(sells)
        if (!shift(acc[3]!, -pays) || !shift(acc[4]!, pays)) return fail
      }
    }
    if (payer.lamports < 0 || [...a.values()].some((x) => x.lamports < 0)) return { err: { InstructionError: [0, { Custom: 1 }] }, state: a }
    if (!real || this.twist) this.twist?.(a)
    return { err: null, state: a }
  }
  land(raw: Buffer) {
    const t = VersionedTransaction.deserialize(raw)
    const id = bs58.encode(t.signatures[0]!)
    if (this.landed.has(id) || t.signatures.some((s) => s.every((b) => b === 0))) return id
    const { err, state } = this.run(raw, true)
    if (err === 'BlockhashNotFound') return id
    const pre = this.accounts
    if (!err) this.accounts = state
    this.landed.set(id, { raw, err, pre, post: new Map(this.accounts), slot: this.height, height: this.height, time: Math.floor(Date.now() / 1000) })
    return id
  }
  /** Everything prepared so far is too old now. */
  expire() { this.hashes.clear(); this.height += 1000 }

  answer(method: string, p: any[]): unknown {
    this.calls.push(method)
    const at = (value: unknown) => ({ context: { slot: this.lag ? 1 : this.height }, value })
    const show = (a?: Acc | null) => (a && a.lamports > 0 ? { owner: a.owner, lamports: a.lamports, data: [a.data.toString('base64'), 'base64'], executable: false, rentEpoch: 0 } : null)
    const tokens = (a: Map<string, Acc>, keys: string[]) => keys.flatMap((k, accountIndex) => {
      const acc = a.get(k)
      if (acc?.owner !== TOKEN || acc.data.length !== ACCOUNT_SIZE) return []
      const t = AccountLayout.decode(acc.data)
      return [{ accountIndex, mint: t.mint.toBase58(), owner: t.owner.toBase58(), uiTokenAmount: { amount: String(t.amount), decimals: 6, uiAmount: null } }]
    })
    switch (method) {
      case 'getMultipleAccounts': return at(p[0].map((k: string) => show(this.accounts.get(k))))
      case 'getAccountInfo': return at(show(this.accounts.get(p[0])))
      case 'isBlockhashValid': return at(this.hashes.has(p[0]))
      case 'getLatestBlockhash': return at({ blockhash: hash(), lastValidBlockHeight: this.height + 150 })
      case 'getEpochInfo': return { epoch: 1, slotsInEpoch: 1, slotIndex: 1, absoluteSlot: this.height, blockHeight: this.height }
      case 'getTokenAccountsByOwner': return at([...this.accounts].filter(([, a]) => a.data.length === ACCOUNT_SIZE && (p[1].mint ? AccountLayout.decode(a.data).mint.toBase58() === p[1].mint : a.owner === p[1].programId) && AccountLayout.decode(a.data).owner.toBase58() === p[0]).map(([pubkey, a]) => ({ pubkey, account: show(a) })))
      case 'getProgramAccounts': return [...this.accounts].filter(([, a]) => a.owner === p[0] && p[1].filters.every((f: any) => { const want = Buffer.from(bs58.decode(f.memcmp.bytes)); return a.data.subarray(f.memcmp.offset, f.memcmp.offset + want.length).equals(want) })).map(([pubkey, a]) => ({ pubkey, account: show(a) }))
      case 'simulateTransaction': {
        const { err, state } = this.run(Buffer.from(p[0], 'base64'), false)
        return at({ err, logs: [], accounts: err ? null : p[1].accounts.addresses.map((k: string) => show(state.get(k))) })
      }
      case 'sendTransaction': {
        this.sent.push(p[0])
        const raw = Buffer.from(p[0], 'base64')
        return this.drop ? bs58.encode(VersionedTransaction.deserialize(raw).signatures[0]!) : this.land(raw)
      }
      case 'getSignatureStatuses': return at(p[0].map((s: string) => { const t = this.lag ? undefined : this.landed.get(s); return t ? { slot: t.slot, confirmations: null, err: t.err, confirmationStatus: 'finalized' } : null }))
      case 'getSignaturesForAddress': {
        const mine = [...this.landed].filter(([, t]) => VersionedTransaction.deserialize(t.raw).message.staticAccountKeys.some((k) => k.toBase58() === p[0])).reverse().map(([signature, t]) => ({ signature, slot: t.slot, err: t.err, memo: null, blockTime: t.time }))
        const list = [...this.dust.map((d) => ({ ...d, slot: this.height, err: null, memo: null })), ...mine].sort((a, b) => b.blockTime - a.blockTime)
        const from = p[1].before ? list.findIndex((s) => s.signature === p[1].before) + 1 : 0
        return list.slice(from, from + Math.min(p[1].limit, 1000))
      }
      case 'getTransaction': {
        const t = this.landed.get(p[0]) ?? (this.dust.some((d) => d.signature === p[0]) ? this.other! : undefined)
        if (!t) return null
        const { message: m, signatures, version } = VersionedTransaction.deserialize(t.raw)
        const keys = this.keys(m)
        return {
          slot: t.slot, blockTime: t.time, version,
          meta: { err: t.err, fee: 5000, preBalances: keys.map((k) => t.pre.get(k)?.lamports ?? 0), postBalances: keys.map((k) => t.post.get(k)?.lamports ?? 0), preTokenBalances: tokens(t.pre, keys), postTokenBalances: tokens(t.post, keys) },
          transaction: {
            signatures: signatures.map((s) => bs58.encode(s)),
            message: {
              accountKeys: m.staticAccountKeys.map(String), header: m.header, recentBlockhash: m.recentBlockhash,
              instructions: m.compiledInstructions.map((i) => ({ programIdIndex: i.programIdIndex, accounts: [...i.accountKeyIndexes], data: bs58.encode(i.data) })),
              ...(version === 0 ? { addressTableLookups: m.addressTableLookups.map((l) => ({ accountKey: l.accountKey.toBase58(), writableIndexes: l.writableIndexes, readonlyIndexes: l.readonlyIndexes })) } : {}),
            },
          },
        }
      }
      default: return undefined
    }
  }
}

let fake = new Net()
let das: ((params: any) => unknown) | null = null
const server = createServer((req, res) => {
  let body = ''
  req.on('data', (d: Buffer) => { body += d })
  req.on('end', () => {
    const { id, method, params } = JSON.parse(body) as { id: string; method: string; params: any[] }
    const result = method === 'searchAssets' || method === 'getAsset' ? das?.(params) : fake.answer(method, params)
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(result === undefined ? { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } } : { jsonrpc: '2.0', id, result }))
  })
})
await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
afterAll(() => { server.close() })
const connection = new Connection(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, { commitment: 'confirmed', disableRetryOnRateLimit: true })
const real = F.foreignChain({ connection, ready: async () => {}, net, read: transactionReader(connection.rpcEndpoint) })

let orders = 0
beforeEach(() => {
  fake = new Net()
  das = null
  // A new network has never seen what an earlier test prepared.
  run('DELETE FROM intents')
  fake.fund(player.publicKey, 1_000_000_000)
  fake.fund(shop.publicKey, 1_000_000_000)
  fake.fund(maker.publicKey, 1_000_000_000)
  fake.give(player.publicKey, usdcMint, 60_000_000n)
  fake.give(shop.publicKey, usdcMint, 5n)
  fake.give(maker.publicKey, usdcMint, 1_000_000_000n)
  orders++
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

const prepare = (transaction: VersionedTransaction | string | null, promise: Promised = pay, order = `o${orders}`) =>
  real.prepareForeign({ order, gameId: 'g', wallet: me, transaction: transaction && typeof transaction !== 'string' ? b64(transaction) : (transaction as string | null), promise })
const sign = (signable: { base64?: string }, who = player) => {
  const t = VersionedTransaction.deserialize(Buffer.from(signable.base64!, 'base64'))
  t.sign([who])
  return b64(t)
}

describe('paying for a pack', () => {
  test('checked, rehearsed, stored, sent, and settled with what really moved', async () => {
    const { signable, moves } = await prepare(pack({ blockhash: fake.hash() }))
    expect(moves).toEqual({ sol: 0n, usdc: -PROMISE_USDC })
    expect(signable.kind).toBe('sign')
    expect((await real.foreignState(signable.intent)).status).toBe('unsigned')
    const kept = await real.acceptForeign(signable.intent, sign(signable))
    expect(kept).toMatchObject({ status: 'waiting', transaction: sign(signable) })
    // Stored first. Sending is the next step, so a crash here loses nothing.
    expect(fake.sent).toHaveLength(0)
    expect((await real.foreignState(signable.intent)).status).toBe('waiting')
    expect(fake.sent).toEqual([sign(signable)])
    const done = await real.foreignState(signable.intent)
    expect(done).toMatchObject({ status: 'landed', signature: kept.signature, moved: { usdc: -PROMISE_USDC, sol: 0n } })
    expect(fake.amount(shop.publicKey)).toBe(PROMISE_USDC + 5n)
    expect(get<{ status: string; signature: string }>('SELECT * FROM intents WHERE id = ?', signable.intent)).toMatchObject({ status: 'done', signature: kept.signature })
    const calls = fake.calls.length
    expect(await real.foreignState(signable.intent)).toEqual(done)
    expect(fake.calls).toHaveLength(calls)
    expect(await code(prepare(pack({ blockhash: fake.hash() })))).toBe('already_paid')
  })

  test('sending again never pays twice, from two processes at once', async () => {
    const { signable } = await prepare(pack({ blockhash: fake.hash() }))
    await Promise.all([real.acceptForeign(signable.intent, sign(signable)), real.acceptForeign(signable.intent, sign(signable))])
    fake.drop = true
    for (let i = 0; i < 3; i++) expect((await real.foreignState(signable.intent)).status).toBe('waiting')
    expect(new Set(fake.sent).size).toBe(1)
    fake.drop = false
    await Promise.all([real.foreignState(signable.intent), real.foreignState(signable.intent)])
    const both = await Promise.all([real.foreignState(signable.intent), real.foreignState(signable.intent)])
    expect(both.map((s) => s.status)).toEqual(['landed', 'landed'])
    expect(fake.amount(player.publicKey)).toBe(60_000_000n - PROMISE_USDC)
  })

  test('while one payment can still land there is no second one for the same order', async () => {
    const [a, b] = [await prepare(pack({ blockhash: fake.hash() })), await prepare(pack({ blockhash: fake.hash() }))]
    expect(a.signable.intent).not.toBe(b.signable.intent)
    await real.acceptForeign(a.signable.intent, sign(a.signable))
    fake.drop = true
    expect(await code(real.acceptForeign(b.signable.intent, sign(b.signable)))).toBe('pending')
    expect(await code(prepare(pack({ blockhash: fake.hash() })))).toBe('pending')
    // Another order is another pack.
    expect(await code(prepare(pack({ blockhash: fake.hash() }), pay, 'other'))).toBe('accepted')
  })

  test('the same transaction asked for twice is one payment', async () => {
    const t = pack({ blockhash: fake.hash() })
    expect((await prepare(t)).signable.intent).toBe((await prepare(t)).signable.intent)
  })

  test('it is only over when nothing can appear later', async () => {
    const { signable } = await prepare(pack({ blockhash: fake.hash() }))
    await real.acceptForeign(signable.intent, sign(signable))
    fake.drop = true
    fake.height += 160
    expect((await real.foreignState(signable.intent)).status).toBe('waiting')
    fake.expire()
    // A node that is behind says it knows nothing. That is no proof.
    fake.lag = true
    expect((await real.foreignState(signable.intent)).status).toBe('waiting')
    expect(await code(prepare(pack({ blockhash: fake.hash() })))).toBe('pending')
    fake.lag = false
    const sent = fake.sent.length
    expect(await real.foreignState(signable.intent)).toMatchObject({ status: 'expired', moved: null })
    expect(fake.sent).toHaveLength(sent)
    // Now a new one is safe.
    expect(await code(prepare(pack({ blockhash: fake.hash() })))).toBe('accepted')
  })

  test('a payment that landed at the last moment is found, not made again', async () => {
    const { signable } = await prepare(pack({ blockhash: fake.hash() }))
    const signed = sign(signable)
    // The wallet sent it itself and our answer got lost: no signature ever reached us.
    fake.land(Buffer.from(signed, 'base64'))
    fake.expire()
    expect(await code(prepare(pack({ blockhash: fake.hash() })))).toBe('already_paid')
    expect(fake.amount(player.publicKey)).toBe(60_000_000n - PROMISE_USDC)
  })

  test('the same when the player is the first signer and we never learn the id', async () => {
    const { signable } = await prepare(pack({ blockhash: fake.hash(), payer: player, sign: [] }))
    expect(get<{ data: string }>('SELECT data FROM intents WHERE id = ?', signable.intent)!.data).toContain('"txid":null')
    fake.land(Buffer.from(sign(signable), 'base64'))
    fake.expire()
    expect(await real.foreignState(signable.intent)).toMatchObject({ status: 'landed', signature: [...fake.landed.keys()][0] })
  })

  test('and while it could still arrive there is no second one, for any order of that wallet', async () => {
    const first = await prepare(pack({ blockhash: fake.hash(), payer: player, sign: [] }), pay, 'one')
    expect(await code(prepare(pack({ blockhash: fake.hash(), payer: player, sign: [] }), pay, 'one'))).toBe('still_open')
    expect(await code(prepare(pack({ blockhash: fake.hash() }), pay, 'two'))).toBe('still_open')
    // The wallet sent it on its own. We find it at once, not only when its time is over.
    const id = fake.land(Buffer.from(sign(first.signable), 'base64'))
    expect(await code(prepare(pack({ blockhash: fake.hash() }), pay, 'two'))).toBe('already_paid')
    expect(await real.foreignState(first.signable.intent)).toMatchObject({ status: 'landed', signature: id })
    // It is settled now, so the next order may go on.
    expect(await code(prepare(pack({ blockhash: fake.hash() }), pay, 'two'))).toBe('accepted')
  })

  test('nobody can hide it behind a flood of other transactions', async () => {
    const { signable } = await prepare(pack({ blockhash: fake.hash(), payer: player, sign: [] }))
    const id = fake.land(Buffer.from(sign(signable), 'base64'))
    // The payment is the oldest of 150 in the same seconds.
    fake.flood(150, 0)
    fake.dust.forEach((d) => { d.blockTime += 1 })
    fake.expire()
    const states: string[] = []
    for (let i = 0; i < 5 && states.at(-1) !== 'landed'; i++) states.push((await real.foreignState(signable.intent)).status)
    // Sixty at a time, and each look goes on where the last one stopped.
    expect(states).toEqual(['unsigned', 'unsigned', 'landed'])
    expect((await real.foreignState(signable.intent)).signature).toBe(id)
  })

  test('transactions from another time are not read at all, and a long list has an end', async () => {
    const { signable } = await prepare(pack({ blockhash: fake.hash(), payer: player, sign: [] }))
    fake.flood(2_500)
    // All of them came an hour later.
    fake.dust.forEach((d) => { d.blockTime += 3600 })
    fake.expire()
    fake.calls = []
    const states: string[] = []
    for (let i = 0; i < 5 && states.at(-1) !== 'expired'; i++) states.push((await real.foreignState(signable.intent)).status)
    expect(states).toEqual(['unsigned', 'unsigned', 'expired'])
    expect(fake.calls).not.toContain('getTransaction')
  })

  test('a payment that fails on the chain moved nothing and says so', async () => {
    const { signable } = await prepare(pack({ blockhash: fake.hash() }))
    await real.acceptForeign(signable.intent, sign(signable))
    fake.give(player.publicKey, usdcMint, 1n)
    await real.foreignState(signable.intent)
    expect(await real.foreignState(signable.intent)).toMatchObject({ status: 'failed', why: 'There is not enough in your wallet for this.' })
    fake.give(player.publicKey, usdcMint, 60_000_000n)
    expect(await code(prepare(pack({ blockhash: fake.hash() })))).toBe('accepted')
  })

  test('a payment the seller confirmed first counts as paid, even after we called it expired', async () => {
    for (const expired of [false, true]) {
      const order = `seller-${expired}`
      const { signable } = await prepare(pack({ blockhash: fake.hash() }), pay, order)
      await real.acceptForeign(signable.intent, sign(signable))
      fake.drop = true
      if (expired) {
        fake.expire()
        expect((await real.foreignState(signable.intent)).status).toBe('expired')
      }
      closeIntent(signable.intent, `paid:${order}`)
      expect((await real.foreignState(signable.intent)).status).toBe('landed')
      expect(await code(prepare(pack({ blockhash: fake.hash() }), pay, order))).toBe('already_paid')
    }
  })

  test('a changed answer from the wallet is never stored or sent', async () => {
    const { signable } = await prepare(pack({ blockhash: fake.hash() }))
    const other = pack({ blockhash: fake.hash(), sign: [shop, player] })
    expect(await code(real.acceptForeign(signable.intent, b64(other)))).toBe('changed')
    expect((await real.foreignState(signable.intent)).status).toBe('unsigned')
    expect(fake.sent).toHaveLength(0)
    run('UPDATE intents SET expires_at = 1 WHERE id = ?', signable.intent)
    expect(await code(real.acceptForeign(signable.intent, sign(signable)))).toBe('expired')
    expect(await code(real.acceptForeign('nope', sign(signable)))).toBe('intent_missing')
  })

  test('what can not work is said before the wallet opens', async () => {
    expect(await code(prepare(pack()))).toBe('expired')
    expect(fake.calls).not.toContain('simulateTransaction')
    expect(await code(prepare(null))).toBe('bad_transaction')
    expect(await code(prepare(pack({ blockhash: fake.hash() }), { step: 'pay', usdc: 0n, memo: MEMO }))).toBe('bad_amount')
    fake.give(player.publicKey, usdcMint, 24_999_999n)
    await expect(prepare(pack({ blockhash: fake.hash() }))).rejects.toThrow('This wallet holds 24.999999 USDC. The pack costs 25 USDC.')
    expect(get<{ n: number }>(`SELECT COUNT(*) n FROM intents WHERE json_extract(data, '$.order') = ?`, `o${orders}`)!.n).toBe(0)
  })

  test.each<[string, (a: Map<string, Acc>) => void, RegExp]>([
    ['more USDC than the price', (a) => { a.get(purse(player.publicKey).toBase58())!.data.writeBigUInt64LE(1n, 64) }, /takes 59\.999999 USDC instead of 25 USDC/],
    ['SOL next to the price', (a) => { a.get(me)!.lamports -= 2000 }, /also takes 0\.000007 SOL/],
    ['a price that never reaches the shop', (a) => { a.get(purse(shop.publicKey).toBase58())!.data.writeBigUInt64LE(5n, 64) }, /does not arrive/],
  ])('%s shows in the rehearsal and is refused', async (_, twist, why) => {
    const t = pack({ blockhash: fake.hash(), payer: player, sign: [] })
    fake.twist = twist
    await expect(prepare(t)).rejects.toThrow(why)
    fake.twist = null
    expect((await prepare(t)).moves).toEqual({ sol: -5000n, usdc: -PROMISE_USDC })
  })

  test('the first signature stays', async () => {
    const { signable } = await prepare(pack({ blockhash: fake.hash() }))
    const first = await real.acceptForeign(signable.intent, sign(signable))
    expect(F.keepSignature(signable.intent, 'another one', 'another id')).toEqual(first)
    expect(await real.foreignState(signable.intent)).toMatchObject({ transaction: sign(signable) })
  })

  test('address tables come from the chain, and one that is going away is refused', async () => {
    const TABLES = 'AddressLookupTab1e1111111111111111111111111'
    const key = Keypair.generate().publicKey
    const store = (addresses: PublicKey[], off = 2n ** 64n - 1n, owner = TABLES) => {
      const head = Buffer.alloc(56)
      head.writeUInt32LE(1, 0)
      head.writeBigUInt64LE(off, 4)
      fake.accounts.set(key.toBase58(), { owner, lamports: 1, data: Buffer.concat([head, ...addresses.map((a) => a.toBuffer())]) })
    }
    const t = () => pack({ blockhash: fake.hash(), tables: [table([purse(shop.publicKey)], key)] })
    await expect(prepare(t())).rejects.toThrow(/does not exist/)
    store([purse(thief.publicKey)])
    await expect(prepare(t())).rejects.toThrow(/different receiver/)
    store([purse(shop.publicKey)], 5n)
    await expect(prepare(t())).rejects.toThrow(/being removed/)
    store([purse(shop.publicKey)], undefined, thief.publicKey.toBase58())
    await expect(prepare(t())).rejects.toThrow(/does not exist/)
    store([purse(shop.publicKey)])
    expect(await code(prepare(t()))).toBe('accepted')
  })

  test('the ordinary settle route does not touch these requests', async () => {
    const { signable } = await prepare(pack({ blockhash: fake.hash() }))
    expect(await code(chain().settle(signable.intent, `demo:${signable.intent}`))).toBe('intent_missing')
  })
})

describe('swapping', () => {
  const terms: Promised = { step: 'swap', solIn: 200_000_000n, solMax: 205_000_000n, usdcMin: PROMISE_USDC }
  /** Like the real market maker orders: it pays the fee, signs last, and its id is unknown until then. */
  function fill({ sells = 200_000_000n, pays = 25_100_000n, to = purse(player.publicKey), blockhash = fake.hash(), alone = false } = {}) {
    const data = Buffer.alloc(39)
    Buffer.from('a860b7a35c0a28a0', 'hex').copy(data)
    data.writeBigUInt64LE(sells, 8)
    data.writeBigUInt64LE(pays, 16)
    const key = (pubkey: PublicKey, isWritable = true, isSigner = false) => ({ pubkey, isWritable, isSigner })
    return new VersionedTransaction(new TransactionMessage({
      payerKey: (alone ? player : maker).publicKey, recentBlockhash: blockhash,
      instructions: [
        ComputeBudgetProgram.setComputeUnitLimit({ units: 16_000 }),
        createAssociatedTokenAccountIdempotentInstruction(player.publicKey, purse(player.publicKey), player.publicKey, usdcMint),
        new TransactionInstruction({ programId: fillProgram, keys: [key(player.publicKey, true, true), key(maker.publicKey, true, !alone), key(fillProgram, false), key(purse(maker.publicKey)), key(to)], data }),
      ],
    }).compileToV0Message())
  }

  test('a first USDC account, a market maker who signs last, and an answer that got lost', async () => {
    fake.accounts.delete(purse(player.publicKey).toBase58())
    const { signable, moves } = await prepare(fill(), terms)
    expect(moves).toEqual({ sol: -200_000_000n - BigInt(RENT), usdc: 25_100_000n })
    const kept = await real.acceptForeign(signable.intent, sign(signable))
    expect(kept).toMatchObject({ status: 'waiting', signature: null })
    expect((await real.foreignState(signable.intent)).status).toBe('waiting')
    // Not everybody has signed, so there is nothing we could send.
    expect(fake.sent).toHaveLength(0)
    const complete = VersionedTransaction.deserialize(Buffer.from(kept.transaction!, 'base64'))
    complete.sign([maker])
    const id = fake.land(Buffer.from(b64(complete), 'base64'))
    expect(await real.foreignState(signable.intent)).toMatchObject({ status: 'landed', signature: id, moved: moves })
    // After a swap that arrived, a second one for the same order is allowed.
    expect(await code(prepare(fill(), terms))).toBe('accepted')
  })

  test('the id Jupiter reports is believed only when it is this very transaction', async () => {
    const { signable } = await prepare(fill(), terms)
    const { transaction } = await real.acceptForeign(signable.intent, sign(signable))
    const wrong = fill()
    wrong.sign([maker, player])
    const stranger = fake.land(Buffer.from(b64(wrong), 'base64'))
    expect((await real.foreignState(signable.intent, stranger)).status).toBe('waiting')
    const complete = VersionedTransaction.deserialize(Buffer.from(transaction!, 'base64'))
    complete.sign([maker])
    const id = fake.land(Buffer.from(b64(complete), 'base64'))
    expect(await real.foreignState(signable.intent, id)).toMatchObject({ status: 'landed', signature: id })
  })

  test('a swap only the player signs has an id at once, and Jupiter sends it, not we', async () => {
    const { signable, moves } = await prepare(fill({ alone: true }), terms)
    expect(moves).toEqual({ sol: -200_005_000n, usdc: 25_100_000n })
    const { signature, transaction } = await real.acceptForeign(signable.intent, sign(signable))
    expect((await real.foreignState(signable.intent)).status).toBe('waiting')
    expect(fake.sent).toHaveLength(0)
    expect(fake.land(Buffer.from(transaction!, 'base64'))).toBe(signature)
    expect(await real.foreignState(signable.intent)).toMatchObject({ status: 'landed', signature, moved: moves })
  })

  test('the rent of a first USDC account counts: in what the player was shown, and in what the wallet needs', async () => {
    fake.accounts.delete(purse(player.publicKey).toBase58())
    await expect(prepare(fill(), { ...terms, solMax: 200_000_000n })).rejects.toThrow('it takes 0.20203928 SOL, and it should take 0.2 SOL at most')
    fake.fund(player.publicKey, 200_000_001)
    expect(await code(prepare(fill(), terms))).toBe('low_balance')
  })

  test('a swap that never landed ends as expired', async () => {
    const { signable } = await prepare(fill(), terms)
    await real.acceptForeign(signable.intent, sign(signable))
    fake.expire()
    expect((await real.foreignState(signable.intent)).status).toBe('expired')
  })

  const steal = (key: () => PublicKey, change: (a: Acc) => void) => (a: Map<string, Acc>) => change(a.get(key().toBase58())!)
  test.each<[string, () => VersionedTransaction, ((a: Map<string, Acc>) => void) | null, RegExp]>([
    ['more SOL than shown', () => fill(), steal(() => player.publicKey, (a) => { a.lamports -= 50_000_000 }), /takes 0\.25 SOL, and it should take 0\.2 SOL at most/],
    ['less USDC than promised', () => fill(), steal(() => purse(player.publicKey), (a) => { a.data.writeBigUInt64LE(60_000_000n + 24_999_999n, 64) }), /only 24\.999999 USDC would arrive/],
    ['the USDC goes to somebody else', () => { fake.give(thief.publicKey, usdcMint, 0n); return fill({ to: purse(thief.publicKey) }) }, null, /only 0 USDC would arrive/],
    ['a hidden approval', () => fill(), steal(() => purse(player.publicKey), (a) => { a.data = tokenData(player.publicKey, usdcMint, 85_100_000n, thief.publicKey) }), /changes who controls/],
    ['a hidden new owner', () => fill(), steal(() => purse(player.publicKey), (a) => { a.data = tokenData(thief.publicKey, usdcMint, 85_100_000n) }), /changes who controls/],
    ['a new account that somebody else may empty', () => { fake.accounts.delete(purse(player.publicKey).toBase58()); return fill() }, steal(() => purse(player.publicKey), (a) => { a.data = tokenData(player.publicKey, usdcMint, 25_100_000n, thief.publicKey) }), /opens an account that somebody else can use/],
    ['a wallet handed to a program', () => fill(), steal(() => player.publicKey, (a) => { a.owner = thief.publicKey.toBase58() }), /changes your wallet itself/],
    ['a closed USDC account', () => fill(), (a) => { a.delete(purse(player.publicKey).toBase58()) }, /closes one of your accounts/],
  ])('%s shows in the rehearsal and is refused', async (_, make, twist, why) => {
    const t = make()
    fake.twist = twist
    await expect(prepare(t, terms)).rejects.toThrow(why)
    expect(get<{ n: number }>(`SELECT COUNT(*) n FROM intents WHERE json_extract(data, '$.order') = ?`, `o${orders}`)!.n).toBe(0)
  })

  test('the USDC may only go to the usual account, not to another one that says it is the player\'s', async () => {
    // The thief made it. The player owns it on paper, but the thief may close it and open it again as his own.
    const lent = Keypair.generate().publicKey
    fake.accounts.set(lent.toBase58(), { owner: TOKEN, lamports: RENT, data: tokenData(player.publicKey, usdcMint, 0n, undefined, thief.publicKey) })
    await expect(prepare(fill({ to: lent }), terms)).rejects.toThrow('the USDC would go to another account than your usual one')
    // Also when nobody else has a right to it, because packs are only paid from the usual one.
    fake.accounts.set(lent.toBase58(), { owner: TOKEN, lamports: RENT, data: tokenData(player.publicKey, usdcMint, 0n) })
    await expect(prepare(fill({ to: lent }), terms)).rejects.toThrow('the USDC would go to another account than your usual one')
    expect(await code(prepare(fill(), terms))).toBe('accepted')
  })

  test('SOL that comes back wrapped may not end in an account somebody else can close', () => {
    const [usual, lent] = [purse(player.publicKey, NATIVE_MINT).toBase58(), Keypair.generate().publicKey.toBase58()]
    const snap = (owner: string, lamports: number, data: Buffer) => ({ owner, lamports: BigInt(lamports), data })
    const state = (sol: number, usdc: bigint, key: string, wrapped: number, closer?: PublicKey) => ({
      [me]: snap(SYSTEM, sol, Buffer.alloc(0)),
      [purse(player.publicKey).toBase58()]: snap(TOKEN, RENT, tokenData(player.publicKey, usdcMint, usdc)),
      [key]: snap(TOKEN, RENT + wrapped, tokenData(player.publicKey, NATIVE_MINT, BigInt(wrapped), undefined, closer)),
    })
    const effect = (key: string, closer?: PublicKey) => () =>
      F.checkEffect({ writable: [me, purse(player.publicKey).toBase58(), key], fee: 5000n }, me, terms, net, state(1_000_000_000, 0n, key, 0, closer), state(600_000_000, PROMISE_USDC, key, 200_000_000, closer))
    expect(effect(usual)()).toEqual({ sol: -200_000_000n, usdc: PROMISE_USDC })
    expect(effect(lent)).toThrow('SOL would go to another account than your usual one')
    expect(effect(usual, thief.publicKey)).toThrow('SOL would go to another account than your usual one')
  })

  test('another token in the wallet may not shrink, and wrapped SOL counts as SOL', () => {
    const other = Keypair.generate().publicKey
    const wsol = purse(player.publicKey, NATIVE_MINT).toBase58()
    const snap = (owner: string, lamports: number, data: Buffer) => ({ owner, lamports: BigInt(lamports), data })
    const state = (o: { sol: number; usdc: bigint; other?: bigint; wrapped?: number }) => ({
      [me]: snap(SYSTEM, o.sol, Buffer.alloc(0)),
      [purse(player.publicKey).toBase58()]: snap(TOKEN, RENT, tokenData(player.publicKey, usdcMint, o.usdc)),
      [purse(player.publicKey, other).toBase58()]: snap(TOKEN, RENT, tokenData(player.publicKey, other, o.other ?? 5n)),
      [wsol]: o.wrapped ? snap(TOKEN, o.wrapped, tokenData(player.publicKey, NATIVE_MINT, BigInt(o.wrapped - RENT))) : null,
    })
    const before = state({ sol: 1_000_000_000, usdc: 0n, wrapped: 300_000_000 })
    const effect = (after: ReturnType<typeof state>) => () => F.checkEffect({ writable: Object.keys(before), fee: 5000n }, me, terms, net, before, after)
    // The swap closes the wrapped account, so what was in it comes back as SOL.
    expect(effect(state({ sol: 1_099_995_000, usdc: PROMISE_USDC }))()).toEqual({ sol: -200_005_000n, usdc: PROMISE_USDC })
    expect(effect(state({ sol: 1_099_994_999, usdc: PROMISE_USDC }))).toThrow('it takes 0.200005001 SOL, and it should take 0.200005 SOL at most')
    expect(effect(state({ sol: 1_099_995_000, usdc: PROMISE_USDC, other: 4n }))).toThrow(/another token/)
    expect(effect(state({ sol: 1_099_995_000, usdc: PROMISE_USDC, other: 6n }))).not.toThrow()
  })
})

// ---- Cards -------------------------------------------------------------------------------

describe('cards', () => {
  const [mint, fakeMint, loose, coreCard] = [Keypair.generate().publicKey, Keypair.generate().publicKey, Keypair.generate().publicKey, Keypair.generate().publicKey]
  const str = (s: string, pad = 0) => { const b = Buffer.from(s.padEnd(pad, '\0')); const n = Buffer.alloc(4); n.writeUInt32LE(b.length); return Buffer.concat([n, b]) }
  const metadata = (m: PublicKey, name: string, collection: string, verified: boolean, creators = 1) => Buffer.concat([
    Buffer.from([4]), thief.publicKey.toBuffer(), m.toBuffer(), str(name, 32), str('CC', 10), str('https://nft.example/1', 200), Buffer.from([0, 0]),
    creators ? Buffer.concat([Buffer.from([1, creators, 0, 0, 0]), Buffer.alloc(34 * creators, 3)]) : Buffer.from([0]),
    Buffer.from([1, 1]), Buffer.from([1, 254]), Buffer.from([1, 4]), Buffer.from([1, verified ? 1 : 0]), new PublicKey(collection).toBuffer(), Buffer.alloc(40),
  ])
  const pda = (m: PublicKey) => {
    const program = new PublicKey('metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s')
    return PublicKey.findProgramAddressSync([Buffer.from('metadata'), program.toBuffer(), m.toBuffer()], program)[0].toBase58()
  }

  test('without an index: verified members of the two collections, and nothing that only looks like one', async () => {
    const put = (m: PublicKey, data: Buffer) => {
      fake.give(player.publicKey, m, 1n)
      fake.accounts.set(pda(m), { owner: 'metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s', lamports: 1, data })
    }
    put(mint, metadata(mint, 'PSA 9 Moss Golem', CARD_COLLECTIONS[0], true))
    put(fakeMint, metadata(fakeMint, 'PSA 10 Moss Golem', CARD_COLLECTIONS[0], false, 0))
    put(loose, metadata(loose, 'Something else', thief.publicKey.toBase58(), true, 0))
    fake.accounts.set(coreCard.toBase58(), {
      owner: 'CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d', lamports: 1,
      data: Buffer.concat([Buffer.from([1]), player.publicKey.toBuffer(), Buffer.from([2]), new PublicKey(CARD_COLLECTIONS[1]).toBuffer(), str('CGC 8 River Fox'), str('https://nft.example/2'), Buffer.from([0])]),
    })
    // Compressed cards do not show without an index, so the list says that it may be too short.
    expect(await real.cards(me)).toEqual({ complete: false, cards: [
      { mint: mint.toBase58(), name: 'PSA 9 Moss Golem', collection: CARD_COLLECTIONS[0] },
      { mint: coreCard.toBase58(), name: 'CGC 8 River Fox', collection: CARD_COLLECTIONS[1] },
    ] })
    expect(await real.cards(thief.publicKey.toBase58())).toEqual({ complete: false, cards: [] })
    // The same two, asked for one by one.
    fake.accounts.set(mint.toBase58(), { owner: TOKEN, lamports: 1, data: Buffer.alloc(82) })
    const has = (card: PublicKey, who = me) => real.gotCard(who, card.toBase58(), null)
    expect([await has(mint), await has(coreCard), await has(mint, thief.publicKey.toBase58()), await has(coreCard, thief.publicKey.toBase58())]).toEqual([true, true, false, false])
  })

  test('a compressed card is only judged by an index that knows it', async () => {
    const card = Keypair.generate().publicKey.toBase58()
    expect(await real.gotCard(me, card, null)).toBeNull()
    let asset: object | null = { id: card, burnt: false, ownership: { owner: me } }
    das = ({ id }) => (id === card ? asset ?? undefined : undefined)
    expect(await real.gotCard(me, card, null)).toBe(true)
    expect(await real.gotCard(thief.publicKey.toBase58(), card, null)).toBe(false)
    asset = { id: card, burnt: true, ownership: { owner: me } }
    expect(await real.gotCard(me, card, null)).toBe(false)
  })

  test('the transaction that brought a card counts, also when the card is gone again', async () => {
    fake.accounts.set(mint.toBase58(), { owner: TOKEN, lamports: 1, data: Buffer.alloc(82) })
    fake.give(shop.publicKey, mint, 1n)
    fake.give(player.publicKey, mint, 0n)
    const id = fake.land(Buffer.from(b64(pack({ blockhash: fake.hash(), list: [transfer({ from: purse(shop.publicKey, mint), to: purse(player.publicKey, mint), owner: shop.publicKey, mint, amount: 1n })] })), 'base64'))
    expect(await real.gotCard(me, mint.toBase58(), null)).toBe(true)
    fake.give(player.publicKey, mint, 0n)
    expect(await real.gotCard(me, mint.toBase58(), null)).toBe(false)
    expect(await real.gotCard(me, mint.toBase58(), id)).toBe(true)
    expect(await real.gotCard(thief.publicKey.toBase58(), mint.toBase58(), id)).toBe(false)
  })

  test('a refund is what a transaction of somebody else really brought', async () => {
    const land = (list: TransactionInstruction[], payer = shop) => fake.land(Buffer.from(b64(pack({ blockhash: fake.hash(), payer, sign: [payer], list })), 'base64'))
    fake.give(shop.publicKey, usdcMint, 90_000_000n)
    const back = { from: purse(shop.publicKey), to: purse(player.publicKey), owner: shop.publicKey }
    const time = expect.any(Number) as number
    expect(await real.received(me, land([transfer(back)]))).toEqual({ usdc: PROMISE_USDC, at: time })
    expect(await real.received(me, land([transfer({ ...back, amount: 1n })]))).toEqual({ usdc: 1n, at: time })
    // It went to somebody else.
    fake.give(thief.publicKey, usdcMint, 0n)
    expect(await real.received(me, land([transfer({ ...back, to: purse(thief.publicKey) })]))).toEqual({ usdc: 0n, at: time })
    // One of the player's own transactions is nobody's refund.
    expect(await real.received(me, land([transfer({ from: purse(player.publicKey), to: purse(player.publicKey) })], player))).toEqual({ usdc: 0n, at: time })
    // Unknown, or not a signature at all.
    expect([await real.received(me, bs58.encode(nacl.randomBytes(64))), await real.received(me, 'soon')]).toEqual([null, null])
  })

  test('with an index: the answer is checked again', async () => {
    const asset = (id: string, o = {}) => ({ id, burnt: false, content: { metadata: { name: `Card ${id}` } }, ownership: { owner: me }, grouping: [{ group_key: 'collection', group_value: CARD_COLLECTIONS[1] }], ...o })
    das = ({ grouping }) => ({
      items: grouping[1] !== CARD_COLLECTIONS[1] ? [] : [
        asset('ok'), asset('burned', { burnt: true }), asset('sold', { ownership: { owner: thief.publicKey.toBase58() } }),
        asset('claimed', { grouping: [{ group_key: 'collection', group_value: CARD_COLLECTIONS[1], verified: false }] }), asset('foreign', { grouping: [] }),
      ],
    })
    expect(await real.cards(me)).toEqual({ complete: true, cards: [{ mint: 'ok', name: 'Card ok', collection: CARD_COLLECTIONS[1] }] })
    expect(fake.calls).toHaveLength(0)
  })

  test('USDC is what a pack can be paid with', async () => {
    expect(await real.usdcBalance(me)).toBe(60_000_000n)
    expect(await real.usdcBalance(thief.publicKey.toBase58())).toBe(0n)
  })
})
