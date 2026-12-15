import { connect } from 'node:net';
import type { Socket } from 'node:net';

import type {
    TpmContext,
    TpmReply,
    WindowsTpm
} from '../../../../../src/main/plugins/windows-security';
import { TpmWriter } from '../../../../../src/main/store/windows/tpm/tpm-wire';

const CC_EVICT_CONTROL = 0x120;
const CC_CREATE_PRIMARY = 0x131;
const CC_LOAD = 0x157;
const CC_FLUSH_CONTEXT = 0x165;
const CC_LOAD_EXTERNAL = 0x167;
const CC_READ_PUBLIC = 0x173;
const CC_START_AUTH_SESSION = 0x176;

const RH_OWNER = 0x40000001;
const STORAGE_ROOT_KEY = 0x81000001;

const HANDLE_MAKERS = new Set([CC_LOAD, CC_LOAD_EXTERNAL, CC_START_AUTH_SESSION]);

type Context = { isClosed: boolean; handles: number[] };

export interface SwtpmDevice extends WindowsTpm {
    disconnect(): Promise<void>;
}

const commandOf = (tag: number, code: number, body: TpmWriter): Buffer => {
    const bytes = body.bytes();

    return new TpmWriter()
        .u16(tag)
        .u32(10 + bytes.length)
        .u32(code)
        .raw(bytes)
        .bytes();
};

const passwordAuth = (writer: TpmWriter): TpmWriter =>
    writer.u32(9).u32(0x40000009).u16(0).u8(0).u16(0);

/* the storage root key as Windows provisions it: RSA-2048, restricted decryption, AES-128-CFB */
const storageRootKeyTemplate = (): Buffer =>
    new TpmWriter()
        .u16(0x0001)
        .u16(0x000b)
        .u32(0x00030472)
        .u16(0)
        .u16(0x0006)
        .u16(128)
        .u16(0x0043)
        .u16(0x0010)
        .u16(2048)
        .u32(0)
        .u16(0)
        .bytes();

// swtpm over its raw TCP port, with what Windows adds in front of a real TPM: a provisioned storage root key, and contexts whose closing flushes what was loaded through them
export async function connectSwtpm(address: string): Promise<SwtpmDevice> {
    const [host, port] = address.split(':');
    const socket: Socket = connect(Number(port), host);
    let pending = Buffer.alloc(0);
    let waiting: ((response: Buffer) => void) | null = null;
    let queue: Promise<unknown> = Promise.resolve();

    const deliver = (): void => {
        if (!waiting || pending.length < 6 || pending.length < pending.readUInt32BE(2)) {
            return;
        }

        const size = pending.readUInt32BE(2);
        const resolve = waiting;

        waiting = null;
        resolve(Buffer.from(pending.subarray(0, size)));
        pending = pending.subarray(size);
    };

    socket.on('data', chunk => {
        pending = Buffer.concat([pending, chunk]);
        deliver();
    });

    await new Promise<void>((resolve, reject) => {
        socket.once('connect', resolve);
        socket.once('error', reject);
    });

    const exchange = (command: Buffer): Promise<Buffer> => {
        const next = queue.then(
            () =>
                new Promise<Buffer>(resolve => {
                    waiting = resolve;
                    socket.write(command);
                })
        );

        queue = next;

        return next;
    };

    const isRefused = (response: Buffer): boolean => response.readUInt32BE(6) !== 0;

    const hasRootKey = !isRefused(
        await exchange(commandOf(0x8001, CC_READ_PUBLIC, new TpmWriter().u32(STORAGE_ROOT_KEY)))
    );

    if (!hasRootKey) {
        const created = await exchange(
            commandOf(
                0x8002,
                CC_CREATE_PRIMARY,
                passwordAuth(new TpmWriter().u32(RH_OWNER))
                    .u16(4)
                    .u16(0)
                    .u16(0)
                    .sized(storageRootKeyTemplate())
                    .u16(0)
                    .u32(0)
            )
        );
        const persisted = await exchange(
            commandOf(
                0x8002,
                CC_EVICT_CONTROL,
                passwordAuth(new TpmWriter().u32(RH_OWNER).u32(created.readUInt32BE(10))).u32(
                    STORAGE_ROOT_KEY
                )
            )
        );

        if (isRefused(created) || isRefused(persisted)) {
            throw new Error('swtpm did not take a storage root key');
        }

        await exchange(
            commandOf(0x8001, CC_FLUSH_CONTEXT, new TpmWriter().u32(created.readUInt32BE(10)))
        );
    }

    return {
        /* after the flushes the last closing queued: swtpm keeps what a dropped connection left loaded */
        disconnect: async () => {
            await queue;
            socket.destroy();
        },

        openTpm: () => ({ isClosed: false, handles: [] }) as unknown as TpmContext,

        submitTpmCommand: async (context, command): Promise<TpmReply> => {
            const open = context as unknown as Context;

            if (open.isClosed) {
                return { tbsResult: 0x80284004, response: Buffer.alloc(0) };
            }

            const response = await exchange(command);

            if (HANDLE_MAKERS.has(command.readUInt32BE(6)) && !isRefused(response)) {
                open.handles.push(response.readUInt32BE(10));
            }

            return { tbsResult: 0, response };
        },

        closeTpm: context => {
            const closing = context as unknown as Context;

            closing.isClosed = true;

            for (const handle of closing.handles.splice(0)) {
                void exchange(commandOf(0x8001, CC_FLUSH_CONTEXT, new TpmWriter().u32(handle)));
            }
        }
    };
}
