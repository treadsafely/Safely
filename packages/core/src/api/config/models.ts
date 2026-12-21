import { z } from 'zod';

import type { Build, UserCountryInfo } from '../../entities';

const sHttpsUrl = z.url().refine(value => value.startsWith('https://'), 'must be an https URL');

export interface ConfigParams {
    build: Build;
    version: string; // x.y.z
    userCountryInfo: UserCountryInfo;
    lang: string;
    devToken?: string;
}

// GET /config

export const flagsSchema = z.looseObject({
    enable_app_restrictions: z.boolean().default(false)
});

export type Flags = z.infer<typeof flagsSchema>;
export type FlagKey = keyof typeof flagsSchema.shape;

const flameMintConfigSchema = z.looseObject({
    api_url: sHttpsUrl,
    // both are signed into the burn: no defaults, since too short a notice costs it voting blocks
    burn_notice_blocks: z.number().int().min(0).max(144),
    burn_gap_blocks: z.number().int().min(0).max(20)
});

export type FlameMintConfig = z.infer<typeof flameMintConfigSchema>;

const flameChainConfigSchema = z.looseObject({
    rpc_url: sHttpsUrl,
    explorer_account_url: sHttpsUrl,
    explorer_tx_url: sHttpsUrl,
    // the mint service is optional: a malformed entry hides minting, not the whole network
    mint: flameMintConfigSchema.optional().catch(undefined)
});

export type FlameChainConfig = z.infer<typeof flameChainConfigSchema>;

export const bootConfigSchema = z.looseObject({
    blockchains: z.looseObject({
        bitcoin: z.looseObject({
            mainnet: z.looseObject({
                api_url: sHttpsUrl,
                explorer_account_url: sHttpsUrl,
                explorer_tx_url: sHttpsUrl
            }),
            testnet: z
                .looseObject({
                    api_url: sHttpsUrl,
                    explorer_account_url: sHttpsUrl,
                    explorer_tx_url: sHttpsUrl
                })
                // Required for testnet wallets to work, but made optional for not to throw
                // on the app bootstrap if server gives wrong config and user doesn't have any testent wallets
                .optional()
        }),
        flame: z
            .looseObject({
                // a malformed entry disables Flame on that network instead of failing the whole boot config
                mainnet: flameChainConfigSchema.optional().catch(undefined),
                testnet: flameChainConfigSchema.optional().catch(undefined)
            })
            .optional()
    }),

    notices: z.looseObject({
        home_screen_banners: z.array(
            z.looseObject({
                id: z.string(),
                type: z.enum(['default', 'warn', 'danger', 'transparent']).catch('default'),
                text: z.string(),
                icon: z.string().optional(),
                banner_click_action_url: sHttpsUrl.optional(),
                action_button: z
                    .looseObject({
                        text: z.string(),
                        url: sHttpsUrl
                    })
                    .optional()
            })
        )
    }),

    currencies: z.looseObject({
        prices_api_url: sHttpsUrl,
        supported_currencies: z.array(
            z.looseObject({
                description: z.string(),
                slug: z.string()
            })
        )
    }),

    flags: flagsSchema,

    latest_app_version: z.looseObject({
        version: z.string()
    }),

    references: z.looseObject({
        sync_learn_more_url: sHttpsUrl.optional(),
        legal: z.looseObject({
            privacy_url: sHttpsUrl,
            terms_url: sHttpsUrl
        }),
        support: z.looseObject({
            email: z.string(),
            telegram: z.string()
        })
    }),

    sync: z.looseObject({
        api_url: sHttpsUrl
    }),

    notifications: z
        .looseObject({
            bitcoin: z.looseObject({
                mainnet: z.looseObject({
                    api_url: sHttpsUrl
                })
            })
        })
        .optional()
});

export type BootConfig = z.infer<typeof bootConfigSchema>;

// GET /about

export const taggedTextPostSchema = z.object({
    type: z.literal('taggedTextPost'),
    id: z.string(),
    timestamp: z.number(), // Unix seconds
    tagged_text: z.string(),
    links: z.record(z.string(), z.string()).optional()
});

export const externalLinkPostSchema = z.object({
    type: z.literal('externalLinkPost'),
    id: z.string(),
    timestamp: z.number(), // Unix seconds
    title: z.string(),
    description: z.string(),
    url: z.string(),
    img_url: z.string().optional()
});

export const aboutPostSchema = z.discriminatedUnion('type', [
    taggedTextPostSchema,
    externalLinkPostSchema
]);

export const aboutSchema = z.object({
    posts: z.array(aboutPostSchema)
});

export type TaggedTextPost = z.infer<typeof taggedTextPostSchema>;
export type ExternalLinkPost = z.infer<typeof externalLinkPostSchema>;
export type AboutPost = z.infer<typeof aboutPostSchema>;
export type About = z.infer<typeof aboutSchema>;
