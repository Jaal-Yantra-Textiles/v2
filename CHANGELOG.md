## [13.215.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.215.0...v13.215.1) (2027-01-02)


### Bug Fixes

* **ci:** stop the scenario recorder after each spec; one test database, migrated once ([#3233](https://github.com/Jaal-Yantra-Textiles/v2/issues/3233)) ([95f2447](https://github.com/Jaal-Yantra-Textiles/v2/commit/95f24478df0451a61d54ed02f679c83977f8713c)), closes [#3230](https://github.com/Jaal-Yantra-Textiles/v2/issues/3230)

# [13.215.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.214.0...v13.215.0) (2027-01-02)


### Features

* **access:** JYT's own staff roles in watch mode; Company and role/key changes locked to Full access ([#3232](https://github.com/Jaal-Yantra-Textiles/v2/issues/3232)) ([b043219](https://github.com/Jaal-Yantra-Textiles/v2/commit/b04321976faf23947aec4823075524edfc94e1ec))

# [13.214.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.213.0...v13.214.0) (2027-01-01)


### Bug Fixes

* **payments:** Afterpay stays on offer for an Australian deposit ([#3226](https://github.com/Jaal-Yantra-Textiles/v2/issues/3226)) ([5be585c](https://github.com/Jaal-Yantra-Textiles/v2/commit/5be585c4af0d4de261e3bc83ab8b7596065d256d))
* **access:** owner-only team changes; switched-off partner logins and suspended staff are refused at once ([#3231](https://github.com/Jaal-Yantra-Textiles/v2/issues/3231)) ([00fa9a9](https://github.com/Jaal-Yantra-Textiles/v2/commit/00fa9a9ab9973a0b1b5fcba921bd47e86021d560))


### Features

* **makers:** a maker offers their own fabric, verified by JYT first ([#2753](https://github.com/Jaal-Yantra-Textiles/v2/issues/2753)) ([#3217](https://github.com/Jaal-Yantra-Textiles/v2/issues/3217)) ([4f3fcbf](https://github.com/Jaal-Yantra-Textiles/v2/commit/4f3fcbf92710809a8d46e01c8f0be459427f0a10))
* **inventory-orders:** partner replies to the order email land on the order by themselves; adversarial API specs for the order link ([#3225](https://github.com/Jaal-Yantra-Textiles/v2/issues/3225)) ([88b323d](https://github.com/Jaal-Yantra-Textiles/v2/commit/88b323d6f41d84fd4003b153797c2a21e0beefe1)), closes [#3224](https://github.com/Jaal-Yantra-Textiles/v2/issues/3224)
* **design-orders:** set a design line's quantity; send a design order to its customer ([#3229](https://github.com/Jaal-Yantra-Textiles/v2/issues/3229)) ([85d84d9](https://github.com/Jaal-Yantra-Textiles/v2/commit/85d84d93f897570c9509cbf675c827d4b95911f3))

# [13.213.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.212.0...v13.213.0) (2027-01-01)


### Bug Fixes

* **india-post:** a pushed delivery is kept, hand-typed numbers are followed, parcels show on every screen ([#3224](https://github.com/Jaal-Yantra-Textiles/v2/issues/3224)) ([66c991f](https://github.com/Jaal-Yantra-Textiles/v2/commit/66c991faacc3750fd12d7e7a3823b5e5a34174e9))
* **ci:** monthly partner-bills job looped on the in-memory engine from the 1st ([#3227](https://github.com/Jaal-Yantra-Textiles/v2/issues/3227)) ([67f668e](https://github.com/Jaal-Yantra-Textiles/v2/commit/67f668e7b9dd7001d7096566efca5bfc426ce20b))


### Features

* **quotes:** a brief may send its own quote, and staff see the margin ([#2608](https://github.com/Jaal-Yantra-Textiles/v2/issues/2608)) ([#3219](https://github.com/Jaal-Yantra-Textiles/v2/issues/3219)) ([ea58cd2](https://github.com/Jaal-Yantra-Textiles/v2/commit/ea58cd2689699b75598b6a5f3430154edbbece5a))
* **estimates:** JYT's paid inspection of a maker's pieces ([#3214](https://github.com/Jaal-Yantra-Textiles/v2/issues/3214)) ([4f58c8b](https://github.com/Jaal-Yantra-Textiles/v2/commit/4f58c8b9fadb747dcffe51c475a5c162daef55a9))
* **samples:** one sample request in several fabrics ([#2753](https://github.com/Jaal-Yantra-Textiles/v2/issues/2753)) ([#3216](https://github.com/Jaal-Yantra-Textiles/v2/issues/3216)) ([0bfd004](https://github.com/Jaal-Yantra-Textiles/v2/commit/0bfd0041666d8b8a78184ee14620b5e92ca9daf8))
* **flows:** producer reminders nightly and the partner order email, both through visual flows ([#3221](https://github.com/Jaal-Yantra-Textiles/v2/issues/3221)) ([fa7cd22](https://github.com/Jaal-Yantra-Textiles/v2/commit/fa7cd22445d2d76d1160815bbb0247473d3783b1)), closes [#3212](https://github.com/Jaal-Yantra-Textiles/v2/issues/3212) [#3100](https://github.com/Jaal-Yantra-Textiles/v2/issues/3100)

# [13.212.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.211.0...v13.212.0) (2026-12-31)


### Bug Fixes

* **makers:** a maker's price for a shirt is their shirt rate, not every stitching rate ([#3213](https://github.com/Jaal-Yantra-Textiles/v2/issues/3213)) ([ae03d3e](https://github.com/Jaal-Yantra-Textiles/v2/commit/ae03d3eb0635b89ddad0f7fab587b607eaa9635e))


### Features

* **partner-ui:** activities beside the moodboard on the design page ([#3207](https://github.com/Jaal-Yantra-Textiles/v2/issues/3207)) ([40bb20e](https://github.com/Jaal-Yantra-Textiles/v2/commit/40bb20ee902585d86381cf8b9a00c69d1c3787ae))
* **partners:** four reminders to a producer, off until a start day is set ([#3212](https://github.com/Jaal-Yantra-Textiles/v2/issues/3212)) ([ed1fd38](https://github.com/Jaal-Yantra-Textiles/v2/commit/ed1fd38865ec8b75d6b78dd412f3edf338ed683e))

# [13.211.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.210.0...v13.211.0) (2026-12-31)


### Bug Fixes

* **designs:** price a design on the metres of one piece, not of the whole run ([#3209](https://github.com/Jaal-Yantra-Textiles/v2/issues/3209)) ([a260390](https://github.com/Jaal-Yantra-Textiles/v2/commit/a260390fc86ad14794ecd2f1d87b3bab7bd96153)), closes [#2753](https://github.com/Jaal-Yantra-Textiles/v2/issues/2753)


### Features

* **designs:** what one piece costs, whole-pack prices, and a sample before the full order ([#2753](https://github.com/Jaal-Yantra-Textiles/v2/issues/2753)) ([#3204](https://github.com/Jaal-Yantra-Textiles/v2/issues/3204)) ([f6c82f1](https://github.com/Jaal-Yantra-Textiles/v2/commit/f6c82f1c412813de4199acd8d663187d358f4de6))

# [13.210.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.209.0...v13.210.0) (2026-12-31)


### Features

* **partner-ui:** a producer can edit a design's sizes ([#3206](https://github.com/Jaal-Yantra-Textiles/v2/issues/3206)) ([df0407c](https://github.com/Jaal-Yantra-Textiles/v2/commit/df0407c2afeebad3dfd2acd9a2789f7ece39af8f))
* **mcp:** ask the courier where an order's parcel is, from the admin tools too ([#3211](https://github.com/Jaal-Yantra-Textiles/v2/issues/3211)) ([ad26fe9](https://github.com/Jaal-Yantra-Textiles/v2/commit/ad26fe99c8de13f8cef179edb2854238cbced90a))

# [13.209.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.208.1...v13.209.0) (2026-12-31)


### Bug Fixes

* **partner-ui:** the design board keeps still, and makers' prices come first ([#3202](https://github.com/Jaal-Yantra-Textiles/v2/issues/3202)) ([2e80e99](https://github.com/Jaal-Yantra-Textiles/v2/commit/2e80e99f5eddbda14c3f1da531945d92c14fa576))
* **partner-plans:** the monthly plan is ₹2,000 wherever it is written ([#3208](https://github.com/Jaal-Yantra-Textiles/v2/issues/3208)) ([793db64](https://github.com/Jaal-Yantra-Textiles/v2/commit/793db64200d9c9f7f986061f77a6a1b1f81b1b4d))


### Features

* **partner-ui:** materials have their own part on the design board ([#2947](https://github.com/Jaal-Yantra-Textiles/v2/issues/2947)) ([#3203](https://github.com/Jaal-Yantra-Textiles/v2/issues/3203)) ([6d9075a](https://github.com/Jaal-Yantra-Textiles/v2/commit/6d9075a031adad25461415dc6fe0952a6a123214))

## [13.208.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.208.0...v13.208.1) (2026-12-30)


### Bug Fixes

* **quotes:** the quote page takes off the deposit already paid, as accepting does ([#2984](https://github.com/Jaal-Yantra-Textiles/v2/issues/2984)) ([#3199](https://github.com/Jaal-Yantra-Textiles/v2/issues/3199)) ([636e0d6](https://github.com/Jaal-Yantra-Textiles/v2/commit/636e0d61e25bc75e9ab02ec9017d6358e95c0381))

# [13.208.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.207.0...v13.208.0) (2026-12-30)


### Features

* **b2b:** buying requests from a partner's shop, brief colours, GST on shawls ([#2984](https://github.com/Jaal-Yantra-Textiles/v2/issues/2984), [#2608](https://github.com/Jaal-Yantra-Textiles/v2/issues/2608)) ([#3197](https://github.com/Jaal-Yantra-Textiles/v2/issues/3197)) ([b9d866d](https://github.com/Jaal-Yantra-Textiles/v2/commit/b9d866d7503d78badcea684b58685e9e68c5c3ba))

# [13.207.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.206.0...v13.207.0) (2026-12-30)


### Bug Fixes

* **partner-ui:** a design's fabric cards show their photo, name and JYT's price ([#3196](https://github.com/Jaal-Yantra-Textiles/v2/issues/3196)) ([c3106fe](https://github.com/Jaal-Yantra-Textiles/v2/commit/c3106fed97a659c80856e5b7484cf617a2076d66))
* **runs:** a partner whose shop reaches several places sends from its default one ([#3191](https://github.com/Jaal-Yantra-Textiles/v2/issues/3191)) ([64f0348](https://github.com/Jaal-Yantra-Textiles/v2/commit/64f034831341a430e4fd60a4dc7052483f109699))
* **partner-mcp:** changing one price of a variant keeps the others ([#1966](https://github.com/Jaal-Yantra-Textiles/v2/issues/1966)) ([#3192](https://github.com/Jaal-Yantra-Textiles/v2/issues/3192)) ([fa63fa5](https://github.com/Jaal-Yantra-Textiles/v2/commit/fa63fa5493f1869a0ebf055d29c82fece52cc8a2))
* **partner-ui:** closing the buy-material pop-up no longer leaves the address form behind ([#3195](https://github.com/Jaal-Yantra-Textiles/v2/issues/3195)) ([b052b69](https://github.com/Jaal-Yantra-Textiles/v2/commit/b052b69887999e4c536fc8ba4ffc9e9d45bff496))
* **designs:** JYT fabric taken for a design no longer goes into the metres one piece needs ([#3198](https://github.com/Jaal-Yantra-Textiles/v2/issues/3198)) ([16c4cdd](https://github.com/Jaal-Yantra-Textiles/v2/commit/16c4cdd30b9e0fd64d13dad668d3e7d0e25c79fd))


### Features

* **briefs:** staff can hide, show and reword a style on a live brief ([#3194](https://github.com/Jaal-Yantra-Textiles/v2/issues/3194)) ([22d3712](https://github.com/Jaal-Yantra-Textiles/v2/commit/22d371268510c017aea967269e56f62fd20d1bc4))

# [13.206.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.205.0...v13.206.0) (2026-12-30)


### Features

* **admin-mcp:** set a variant's price without losing the others, and refuse prices in bulk updates ([#1966](https://github.com/Jaal-Yantra-Textiles/v2/issues/1966)) ([#3190](https://github.com/Jaal-Yantra-Textiles/v2/issues/3190)) ([a9512bb](https://github.com/Jaal-Yantra-Textiles/v2/commit/a9512bb7a69aced7532e28322273e36b992ea95b))

# [13.205.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.204.0...v13.205.0) (2026-12-29)


### Bug Fixes

* **assistant:** sensitive actions always go through the approval card ([#3184](https://github.com/Jaal-Yantra-Textiles/v2/issues/3184)) ([65e98cd](https://github.com/Jaal-Yantra-Textiles/v2/commit/65e98cd41fde0cc87c539d88adedab9251565899))


### Features

* **runs:** one final reminder for work accepted and never started, and an answer to "which one?" ([#1232](https://github.com/Jaal-Yantra-Textiles/v2/issues/1232)) ([#3179](https://github.com/Jaal-Yantra-Textiles/v2/issues/3179)) ([b42e7f7](https://github.com/Jaal-Yantra-Textiles/v2/commit/b42e7f7db514931f452671a15d413d03a60a61a4))

# [13.204.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.203.2...v13.204.0) (2026-12-29)


### Bug Fixes

* **payments:** a claim on an inventory order is at most what was received ([#1712](https://github.com/Jaal-Yantra-Textiles/v2/issues/1712)) ([#3176](https://github.com/Jaal-Yantra-Textiles/v2/issues/3176)) ([02045c6](https://github.com/Jaal-Yantra-Textiles/v2/commit/02045c6dc002f8980eab1d0889d6204d555ffa2b))
* **test:** backend build is red on main since [#3176](https://github.com/Jaal-Yantra-Textiles/v2/issues/3176) ([#3180](https://github.com/Jaal-Yantra-Textiles/v2/issues/3180)) ([8593037](https://github.com/Jaal-Yantra-Textiles/v2/commit/859303769d7edae479528352ebec1ef7b3e80596)), closes [#1712](https://github.com/Jaal-Yantra-Textiles/v2/issues/1712) [#2274](https://github.com/Jaal-Yantra-Textiles/v2/issues/2274)


### Features

* **runs:** last step finishes a run, a count completes it; idle runs reminded every 3 days ([#2274](https://github.com/Jaal-Yantra-Textiles/v2/issues/2274), [#1232](https://github.com/Jaal-Yantra-Textiles/v2/issues/1232)) ([#3177](https://github.com/Jaal-Yantra-Textiles/v2/issues/3177)) ([a010d47](https://github.com/Jaal-Yantra-Textiles/v2/commit/a010d47d74d14e966abb9e771839ad2ae650b02c))

## [13.203.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.203.1...v13.203.2) (2026-12-28)


### Bug Fixes

* **inventory-orders:** let a person rule on hand-reversed receipts when closing an order ([#1613](https://github.com/Jaal-Yantra-Textiles/v2/issues/1613)) ([#3175](https://github.com/Jaal-Yantra-Textiles/v2/issues/3175)) ([99f069f](https://github.com/Jaal-Yantra-Textiles/v2/commit/99f069fa9edc564121338157d33cb53c5f666bc9))

## [13.203.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.203.0...v13.203.1) (2026-12-28)


### Bug Fixes

* **producer:** a swapped job names its new maker; swapped-in and replacement jobs carry the steps ([#3174](https://github.com/Jaal-Yantra-Textiles/v2/issues/3174)) ([088460a](https://github.com/Jaal-Yantra-Textiles/v2/commit/088460a8295424c054b0d004fa1b84e890518847)), closes [#3143](https://github.com/Jaal-Yantra-Textiles/v2/issues/3143)

# [13.203.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.202.0...v13.203.0) (2026-12-28)


### Features

* **partner-emails:** partners word their shop's emails, shared and dedicated ([#3162](https://github.com/Jaal-Yantra-Textiles/v2/issues/3162)) ([b39a6cf](https://github.com/Jaal-Yantra-Textiles/v2/commit/b39a6cf385586373c37dd6b84226b88eaa5714f7))
* **partner-ui:** producers swap a stalled maker and add run photos from the job card ([#3062](https://github.com/Jaal-Yantra-Textiles/v2/issues/3062)) ([#3149](https://github.com/Jaal-Yantra-Textiles/v2/issues/3149)) ([7d0e3cc](https://github.com/Jaal-Yantra-Textiles/v2/commit/7d0e3ccf67c66c34b880d77505dc83218e0d3de9)), closes [#3148](https://github.com/Jaal-Yantra-Textiles/v2/issues/3148) [#3148](https://github.com/Jaal-Yantra-Textiles/v2/issues/3148) [#3075](https://github.com/Jaal-Yantra-Textiles/v2/issues/3075) [#3153](https://github.com/Jaal-Yantra-Textiles/v2/issues/3153)
* **partner-ui:** Settings → Emails, word your shop's emails ([#3163](https://github.com/Jaal-Yantra-Textiles/v2/issues/3163)) ([fef54d9](https://github.com/Jaal-Yantra-Textiles/v2/commit/fef54d941d0c6c3bb68946f0b31d8445b4c5309f))
* **producer:** swap a stalled maker after 10 days; producers attach photos to their job's runs ([#3148](https://github.com/Jaal-Yantra-Textiles/v2/issues/3148)) ([64a640e](https://github.com/Jaal-Yantra-Textiles/v2/commit/64a640ed18d9269d27821e92d47c2334192d0019)), closes [#3095](https://github.com/Jaal-Yantra-Textiles/v2/issues/3095) [#3138](https://github.com/Jaal-Yantra-Textiles/v2/issues/3138) [#3129](https://github.com/Jaal-Yantra-Textiles/v2/issues/3129) [#3130](https://github.com/Jaal-Yantra-Textiles/v2/issues/3130) [#3129](https://github.com/Jaal-Yantra-Textiles/v2/issues/3129)

# [13.202.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.201.0...v13.202.0) (2026-12-28)


### Bug Fixes

* **tracking:** 'Not Picked' is not picked up; 'Not Delivered' is not delivered ([#3122](https://github.com/Jaal-Yantra-Textiles/v2/issues/3122)) ([04b66a8](https://github.com/Jaal-Yantra-Textiles/v2/commit/04b66a8a1e88b8f42f6943e9f75ce917fba4e400)), closes [#182](https://github.com/Jaal-Yantra-Textiles/v2/issues/182) [#3107](https://github.com/Jaal-Yantra-Textiles/v2/issues/3107)
* **email:** a delivery claim on a dedicated store goes to the shop, from the shop's sender ([#3124](https://github.com/Jaal-Yantra-Textiles/v2/issues/3124)) ([2e90a63](https://github.com/Jaal-Yantra-Textiles/v2/commit/2e90a6387f38b18dea687545ed0d6a505604c65f)), closes [#3105](https://github.com/Jaal-Yantra-Textiles/v2/issues/3105)
* **partner-ui:** a file picked in Safari uploaded empty ("No files provided for upload") ([#3075](https://github.com/Jaal-Yantra-Textiles/v2/issues/3075)) ([1aa2531](https://github.com/Jaal-Yantra-Textiles/v2/commit/1aa2531a8b40f2575f249970a7c9f72b13054387))
* **payouts:** a finished estimate job drafts its maker payout again ([#3112](https://github.com/Jaal-Yantra-Textiles/v2/issues/3112)) ([f6ec88e](https://github.com/Jaal-Yantra-Textiles/v2/commit/f6ec88ebb5bc9032f6ae19ef6efb1ec1b8ca06d3)), closes [#3098](https://github.com/Jaal-Yantra-Textiles/v2/issues/3098) [#3109](https://github.com/Jaal-Yantra-Textiles/v2/issues/3109)
* **inventory-orders:** a job corrects what an order's lines received ([#1613](https://github.com/Jaal-Yantra-Textiles/v2/issues/1613)) ([#3172](https://github.com/Jaal-Yantra-Textiles/v2/issues/3172)) ([8f1b87b](https://github.com/Jaal-Yantra-Textiles/v2/commit/8f1b87b86f8da6a6167d842ca01b06644c7f5c6e))
* **partner-media:** a library file's address must be in our own storage ([#3131](https://github.com/Jaal-Yantra-Textiles/v2/issues/3131)) ([#3136](https://github.com/Jaal-Yantra-Textiles/v2/issues/3136)) ([9ef810b](https://github.com/Jaal-Yantra-Textiles/v2/commit/9ef810b75fe68c2402788c0641d91c01ed4346fe))
* **inventory-orders:** a receipt never counts more than the supplier recorded sending ([#3131](https://github.com/Jaal-Yantra-Textiles/v2/issues/3131) r2) ([#3139](https://github.com/Jaal-Yantra-Textiles/v2/issues/3139)) ([aa36ff5](https://github.com/Jaal-Yantra-Textiles/v2/commit/aa36ff566640186ff44f59a3ea14c86deeaaf314))
* **payouts:** a run costed in another currency is converted at a recorded rate ([#3097](https://github.com/Jaal-Yantra-Textiles/v2/issues/3097)) ([#3127](https://github.com/Jaal-Yantra-Textiles/v2/issues/3127)) ([6475a8f](https://github.com/Jaal-Yantra-Textiles/v2/commit/6475a8fd18480285efb73ae9927d35595ece6111))
* **payouts:** a run with every piece rejected is not billable ([#3095](https://github.com/Jaal-Yantra-Textiles/v2/issues/3095)) ([#3101](https://github.com/Jaal-Yantra-Textiles/v2/issues/3101)) ([d31783f](https://github.com/Jaal-Yantra-Textiles/v2/commit/d31783f27aa7392adbcfb0e37995ec18b929b8e4)), closes [#3098](https://github.com/Jaal-Yantra-Textiles/v2/issues/3098)
* **payouts:** a run's payout bills what was made, the same figure everywhere ([#3095](https://github.com/Jaal-Yantra-Textiles/v2/issues/3095)) ([#3098](https://github.com/Jaal-Yantra-Textiles/v2/issues/3098)) ([3b9a818](https://github.com/Jaal-Yantra-Textiles/v2/commit/3b9a818d45732758ba7740761a6a74b7e17ef718))
* **storefront:** a store's sign-up box really saves the email ([#3171](https://github.com/Jaal-Yantra-Textiles/v2/issues/3171)) ([cb7ac7b](https://github.com/Jaal-Yantra-Textiles/v2/commit/cb7ac7befc3f13f6d3e09f114018c0be5571e1f3))
* **payments:** a Stripe balance captured short stays due and alerts staff ([#3097](https://github.com/Jaal-Yantra-Textiles/v2/issues/3097)) ([#3126](https://github.com/Jaal-Yantra-Textiles/v2/issues/3126)) ([b575a88](https://github.com/Jaal-Yantra-Textiles/v2/commit/b575a882fa5f5d37a48a74bbb468cca66c9265b5))
* **inventory:** a supplier's send takes an ordinary purchase off their warehouse ([#3103](https://github.com/Jaal-Yantra-Textiles/v2/issues/3103)) ([#3132](https://github.com/Jaal-Yantra-Textiles/v2/issues/3132)) ([8e7baa9](https://github.com/Jaal-Yantra-Textiles/v2/commit/8e7baa98b4f0fb5a9e32bb8ade95a48e4a805fd9)), closes [#3119](https://github.com/Jaal-Yantra-Textiles/v2/issues/3119)
* **analytics:** a working storefront page was recorded as "page not found" ([#3070](https://github.com/Jaal-Yantra-Textiles/v2/issues/3070)) ([d49dda3](https://github.com/Jaal-Yantra-Textiles/v2/commit/d49dda3aee2c9512b9ecf79e236b23d552acec5b))
* **storefront:** add partner domains to the Cloudflare store router, not Vercel ([#3087](https://github.com/Jaal-Yantra-Textiles/v2/issues/3087)) ([55fc1ce](https://github.com/Jaal-Yantra-Textiles/v2/commit/55fc1ce9be6d1e293d287c816e701bc6c49e23f2)), closes [#2636](https://github.com/Jaal-Yantra-Textiles/v2/issues/2636)
* **store-emails:** an email the shop deleted is never reinstalled ([#3131](https://github.com/Jaal-Yantra-Textiles/v2/issues/3131) r2) ([#3142](https://github.com/Jaal-Yantra-Textiles/v2/issues/3142)) ([b30c4cf](https://github.com/Jaal-Yantra-Textiles/v2/commit/b30c4cf8ce038b30e4d16ddbf9c80904d0769876))
* **link:** bind link tokens to their request, refuse reused references, give house money back ([#3125](https://github.com/Jaal-Yantra-Textiles/v2/issues/3125)) ([#3144](https://github.com/Jaal-Yantra-Textiles/v2/issues/3144)) ([c91f653](https://github.com/Jaal-Yantra-Textiles/v2/commit/c91f6539c9f1ece5b6eec993c2e697f8e6fcd08d))
* **store:** collections and categories no longer leak to a key on a bare sales channel; report brand settings saved but not drawn ([#3033](https://github.com/Jaal-Yantra-Textiles/v2/issues/3033) editors slice 1) ([#3040](https://github.com/Jaal-Yantra-Textiles/v2/issues/3040)) ([5be2d49](https://github.com/Jaal-Yantra-Textiles/v2/commit/5be2d49f27f477ffa0f3fbe0eeb77274435db9d3))
* **payu:** complete a checkout paid by PayU through the JYT link ([#343](https://github.com/Jaal-Yantra-Textiles/v2/issues/343)) ([#3088](https://github.com/Jaal-Yantra-Textiles/v2/issues/3088)) ([47e465f](https://github.com/Jaal-Yantra-Textiles/v2/commit/47e465f2a2db63aa22dd9767b92b45f58f820ab0))
* **producer-money:** conditional cancels, locks, payout cap, money back, held later stage ([#3110](https://github.com/Jaal-Yantra-Textiles/v2/issues/3110)) ([0173846](https://github.com/Jaal-Yantra-Textiles/v2/commit/017384653401122715a8eb7d0a63ee02a526f73d)), closes [#3098](https://github.com/Jaal-Yantra-Textiles/v2/issues/3098) [#3112](https://github.com/Jaal-Yantra-Textiles/v2/issues/3112) [#3112](https://github.com/Jaal-Yantra-Textiles/v2/issues/3112)
* **payu:** confirm partner-own PayU payments without the buyer's return ([#3059](https://github.com/Jaal-Yantra-Textiles/v2/issues/3059)) ([b5ec7eb](https://github.com/Jaal-Yantra-Textiles/v2/commit/b5ec7eb684ec01e76a9f641d9244a9cf20a8f4ad))
* **storefront:** custom-domain card reads the live DNS for stores on the router ([#2636](https://github.com/Jaal-Yantra-Textiles/v2/issues/2636)) ([#3048](https://github.com/Jaal-Yantra-Textiles/v2/issues/3048)) ([1a79ab9](https://github.com/Jaal-Yantra-Textiles/v2/commit/1a79ab9cc20e2e28fcccee471b351f594c62b2e9))
* **partner-urls:** design/run media, theme images and payment documents take only our own storage ([#3131](https://github.com/Jaal-Yantra-Textiles/v2/issues/3131)) ([#3150](https://github.com/Jaal-Yantra-Textiles/v2/issues/3150)) ([155fd00](https://github.com/Jaal-Yantra-Textiles/v2/commit/155fd00cf9e87d24486f37d4276e3fa6f75d5102)), closes [#3136](https://github.com/Jaal-Yantra-Textiles/v2/issues/3136) [#3136](https://github.com/Jaal-Yantra-Textiles/v2/issues/3136)
* **partner-media:** detach never strips an image someone else still uses ([#3131](https://github.com/Jaal-Yantra-Textiles/v2/issues/3131)) ([#3135](https://github.com/Jaal-Yantra-Textiles/v2/issues/3135)) ([41848a6](https://github.com/Jaal-Yantra-Textiles/v2/commit/41848a6eb7040124b7b46c599231f2355e91f35c))
* **jyt-materials:** guard withdraw, lapse, count-in and courier receipt of producer fabric ([#3107](https://github.com/Jaal-Yantra-Textiles/v2/issues/3107)) ([aea9e57](https://github.com/Jaal-Yantra-Textiles/v2/commit/aea9e576de19eca26826ea446b2d1f07e9cbb311))
* **producer:** JYT's own warehouse is never a producer's send-to ([#3131](https://github.com/Jaal-Yantra-Textiles/v2/issues/3131) r2) ([#3143](https://github.com/Jaal-Yantra-Textiles/v2/issues/3143)) ([e24faae](https://github.com/Jaal-Yantra-Textiles/v2/commit/e24faae5f59a8e9c4758e30389df7cda6456d9c9))
* **email:** Mailjet sets the reply-to, so replies to a shop's email reach the shop ([#3123](https://github.com/Jaal-Yantra-Textiles/v2/issues/3123)) ([b616cd8](https://github.com/Jaal-Yantra-Textiles/v2/commit/b616cd8460cba1f32592c4d6fe3789ab556df1a6))
* **partner-android:** one unreadable order row no longer fails the whole Orders list ([#3058](https://github.com/Jaal-Yantra-Textiles/v2/issues/3058)) ([76aaa87](https://github.com/Jaal-Yantra-Textiles/v2/commit/76aaa8726abdca99f371e2dd841c52ab4f2cd747))
* **dropship:** one waybill per order when two bookings race ([#3117](https://github.com/Jaal-Yantra-Textiles/v2/issues/3117)) ([3741817](https://github.com/Jaal-Yantra-Textiles/v2/commit/3741817286349381da627087500c168f48405c5e)), closes [#189](https://github.com/Jaal-Yantra-Textiles/v2/issues/189)
* **analytics:** partners read visitors only of websites they provably own ([#3131](https://github.com/Jaal-Yantra-Textiles/v2/issues/3131)) ([#3137](https://github.com/Jaal-Yantra-Textiles/v2/issues/3137)) ([aa4351d](https://github.com/Jaal-Yantra-Textiles/v2/commit/aa4351d9fa34a562637b2efb03138e2551989287))
* **store:** production-link sync never loses, repeats or skips a buyer's news ([#3156](https://github.com/Jaal-Yantra-Textiles/v2/issues/3156), [#3103](https://github.com/Jaal-Yantra-Textiles/v2/issues/3103)) ([#3157](https://github.com/Jaal-Yantra-Textiles/v2/issues/3157)) ([e731259](https://github.com/Jaal-Yantra-Textiles/v2/commit/e7312595459bf86208548c387f0e31287beb6024))
* **runs:** QA failures can never count more pieces than the maker was paid for ([#3131](https://github.com/Jaal-Yantra-Textiles/v2/issues/3131)) ([#3133](https://github.com/Jaal-Yantra-Textiles/v2/issues/3133)) ([b579bd6](https://github.com/Jaal-Yantra-Textiles/v2/commit/b579bd65a8622a98df858e377761caacbc35c28e))
* **dtdc-b2b:** read the pickup and hub events DTDC sends after booking; show DTDC's words for unknown ones ([#3159](https://github.com/Jaal-Yantra-Textiles/v2/issues/3159)) ([a24f190](https://github.com/Jaal-Yantra-Textiles/v2/commit/a24f19086e5809d0c7220a476d817680916895fc))
* **work-orders:** record declines and cancels, guard core admin writes, keep customer work orders to their customer ([#3169](https://github.com/Jaal-Yantra-Textiles/v2/issues/3169)) ([1e710a2](https://github.com/Jaal-Yantra-Textiles/v2/commit/1e710a2e3b7b78e2db8c1de4cddad946e1277e25)), closes [#2303](https://github.com/Jaal-Yantra-Textiles/v2/issues/2303) [#2304](https://github.com/Jaal-Yantra-Textiles/v2/issues/2304) [#2305](https://github.com/Jaal-Yantra-Textiles/v2/issues/2305) [#2319](https://github.com/Jaal-Yantra-Textiles/v2/issues/2319)
* **partner-ui:** saves refresh the screen, store creation keeps the pickup phone, size sheet button ([#1904](https://github.com/Jaal-Yantra-Textiles/v2/issues/1904), [#2008](https://github.com/Jaal-Yantra-Textiles/v2/issues/2008), [#3008](https://github.com/Jaal-Yantra-Textiles/v2/issues/3008)) ([#3167](https://github.com/Jaal-Yantra-Textiles/v2/issues/3167)) ([6614a6d](https://github.com/Jaal-Yantra-Textiles/v2/commit/6614a6dbea4a1dff5a3686903a58c81bc8ccf88e))
* **admin:** SKU on photo bind, run decision on the design page, first-viewed on quotes, partner without a sign-in, Import From Image under Inventory ([#730](https://github.com/Jaal-Yantra-Textiles/v2/issues/730) [#770](https://github.com/Jaal-Yantra-Textiles/v2/issues/770) [#1927](https://github.com/Jaal-Yantra-Textiles/v2/issues/1927) [#1419](https://github.com/Jaal-Yantra-Textiles/v2/issues/1419) [#2386](https://github.com/Jaal-Yantra-Textiles/v2/issues/2386)) ([#3166](https://github.com/Jaal-Yantra-Textiles/v2/issues/3166)) ([be165d1](https://github.com/Jaal-Yantra-Textiles/v2/commit/be165d105725362d45560dc2357d29c7dc0dedac))
* **analytics:** stop storing crawlers as visitors; two clean-up jobs for old rows ([#3071](https://github.com/Jaal-Yantra-Textiles/v2/issues/3071)) ([fc83b71](https://github.com/Jaal-Yantra-Textiles/v2/commit/fc83b71d0b46a3d2b4e6f400545fec8a4b94f506)), closes [#3070](https://github.com/Jaal-Yantra-Textiles/v2/issues/3070)
* **runs:** the cost summary prices a per-unit rate on pieces made, not ordered ([#3145](https://github.com/Jaal-Yantra-Textiles/v2/issues/3145)) ([eec53f7](https://github.com/Jaal-Yantra-Textiles/v2/commit/eec53f7a3df2d146a8f7d65f5792605cc59913c6)), closes [#3095](https://github.com/Jaal-Yantra-Textiles/v2/issues/3095) [#3098](https://github.com/Jaal-Yantra-Textiles/v2/issues/3098)
* **partner-inventory:** the stock item behind someone else's product is read-only ([#3131](https://github.com/Jaal-Yantra-Textiles/v2/issues/3131)) ([#3134](https://github.com/Jaal-Yantra-Textiles/v2/issues/3134)) ([fe409c5](https://github.com/Jaal-Yantra-Textiles/v2/commit/fe409c581667318776c3ef690b23532467eae995))
* **partners:** tighten ownership checks on price lists, storefront keys and product tags ([#3074](https://github.com/Jaal-Yantra-Textiles/v2/issues/3074)) ([d87e517](https://github.com/Jaal-Yantra-Textiles/v2/commit/d87e517c71ec25215876d8c6d00db46240492763))
* **partners:** tighten ownership checks on store update ([#3079](https://github.com/Jaal-Yantra-Textiles/v2/issues/3079)) ([81432e6](https://github.com/Jaal-Yantra-Textiles/v2/commit/81432e6cfdfe153cbcd793e53bca3e785a9ae370))
* **costing:** unknown material is not zero, state rates stay in their state, late logs keep their date ([#1965](https://github.com/Jaal-Yantra-Textiles/v2/issues/1965), [#1975](https://github.com/Jaal-Yantra-Textiles/v2/issues/1975), [#1620](https://github.com/Jaal-Yantra-Textiles/v2/issues/1620)) ([#3168](https://github.com/Jaal-Yantra-Textiles/v2/issues/3168)) ([204e89c](https://github.com/Jaal-Yantra-Textiles/v2/commit/204e89c39dfe29b3e5d90bad9674746562ddb2cb))


### Features

* **payments:** a balance charged short emails the buyer a link for the rest ([#3146](https://github.com/Jaal-Yantra-Textiles/v2/issues/3146)) ([afb7238](https://github.com/Jaal-Yantra-Textiles/v2/commit/afb7238a1b63c035b9ab469574cb7218d13f14c2)), closes [#3126](https://github.com/Jaal-Yantra-Textiles/v2/issues/3126) [#101](https://github.com/Jaal-Yantra-Textiles/v2/issues/101)
* **tenants:** a dedicated store gets its own email set, branded as the shop ([#343](https://github.com/Jaal-Yantra-Textiles/v2/issues/343)) ([#3105](https://github.com/Jaal-Yantra-Textiles/v2/issues/3105)) ([3e3cc4f](https://github.com/Jaal-Yantra-Textiles/v2/commit/3e3cc4f89cf26374f6100ba5c9bbd50737a5ab96)), closes [#3099](https://github.com/Jaal-Yantra-Textiles/v2/issues/3099)
* **inventory:** a job takes past supplier sales off the supplier's warehouse ([#3103](https://github.com/Jaal-Yantra-Textiles/v2/issues/3103)) ([#3147](https://github.com/Jaal-Yantra-Textiles/v2/issues/3147)) ([ca62dd5](https://github.com/Jaal-Yantra-Textiles/v2/commit/ca62dd5345a81fad8617ffeaef6003236892bbc6)), closes [#3132](https://github.com/Jaal-Yantra-Textiles/v2/issues/3132) [#3132](https://github.com/Jaal-Yantra-Textiles/v2/issues/3132) [#3132](https://github.com/Jaal-Yantra-Textiles/v2/issues/3132)
* **tenants:** a JYT maker ships for a dedicated instance, paid before it ships ([#3062](https://github.com/Jaal-Yantra-Textiles/v2/issues/3062)) ([#3083](https://github.com/Jaal-Yantra-Textiles/v2/issues/3083)) ([8262096](https://github.com/Jaal-Yantra-Textiles/v2/commit/8262096e555311210edb397f556c858a1d875e2a))
* **dropship:** a maker books the courier by typing on WhatsApp, asked first ([#3096](https://github.com/Jaal-Yantra-Textiles/v2/issues/3096)) ([#3104](https://github.com/Jaal-Yantra-Textiles/v2/issues/3104)) ([3455107](https://github.com/Jaal-Yantra-Textiles/v2/commit/3455107cec8650615ee762af3f74f116e5046ad7)), closes [#1043](https://github.com/Jaal-Yantra-Textiles/v2/issues/1043) [#3099](https://github.com/Jaal-Yantra-Textiles/v2/issues/3099)
* **payouts:** a maker's estimate job pays for the pieces that arrived ([#3095](https://github.com/Jaal-Yantra-Textiles/v2/issues/3095)) ([#3121](https://github.com/Jaal-Yantra-Textiles/v2/issues/3121)) ([a9ff648](https://github.com/Jaal-Yantra-Textiles/v2/commit/a9ff648c63c0344c2ba24528918d285c984fdcec)), closes [#1596](https://github.com/Jaal-Yantra-Textiles/v2/issues/1596)
* **tenants:** a store-only profile for a partner's dedicated instance ([#343](https://github.com/Jaal-Yantra-Textiles/v2/issues/343)) ([#3044](https://github.com/Jaal-Yantra-Textiles/v2/issues/3044)) ([a088d09](https://github.com/Jaal-Yantra-Textiles/v2/commit/a088d093295e512c27fb590d5c6c01da832676dd))
* **partner-apps:** book DTDC from a run's Send onwards ([#2949](https://github.com/Jaal-Yantra-Textiles/v2/issues/2949)) ([#3050](https://github.com/Jaal-Yantra-Textiles/v2/issues/3050)) ([cfc4384](https://github.com/Jaal-Yantra-Textiles/v2/commit/cfc4384079111da609ef85a1e9454e67f5abec28))
* **producer:** buy from a supplier, deliver straight to the maker ([#3062](https://github.com/Jaal-Yantra-Textiles/v2/issues/3062) slice 3) ([#3119](https://github.com/Jaal-Yantra-Textiles/v2/issues/3119)) ([e049388](https://github.com/Jaal-Yantra-Textiles/v2/commit/e049388acbb860b714474270f3b840f0e07e1157))
* **storefront-shell:** catalogue for the shell drawing — mega/drawer headers, hero and card variants; catalogue answers stay small ([#3033](https://github.com/Jaal-Yantra-Textiles/v2/issues/3033)) ([#3152](https://github.com/Jaal-Yantra-Textiles/v2/issues/3152)) ([7133598](https://github.com/Jaal-Yantra-Textiles/v2/commit/71335988422f9711a71473d42c3d3cf9bc191d4b))
* **producer:** close [#3109](https://github.com/Jaal-Yantra-Textiles/v2/issues/3109)'s gaps — failed booking, stalled maker, where output goes ([#3129](https://github.com/Jaal-Yantra-Textiles/v2/issues/3129)) ([4683bd7](https://github.com/Jaal-Yantra-Textiles/v2/commit/4683bd7ea49b7562e76229d8abfa21c0f6c656e2)), closes [#3108](https://github.com/Jaal-Yantra-Textiles/v2/issues/3108) [#3108](https://github.com/Jaal-Yantra-Textiles/v2/issues/3108) [#3110](https://github.com/Jaal-Yantra-Textiles/v2/issues/3110) [#3138](https://github.com/Jaal-Yantra-Textiles/v2/issues/3138)
* **tenants:** Dedicated server settings + own PayU on an instance ([#343](https://github.com/Jaal-Yantra-Textiles/v2/issues/343)) ([#3057](https://github.com/Jaal-Yantra-Textiles/v2/issues/3057)) ([727dbbd](https://github.com/Jaal-Yantra-Textiles/v2/commit/727dbbdb21b849ce9b80139a939da020ad858cab))
* **jyt-network:** dedicated store's JYT network switches + products it shares with JYT ([#3090](https://github.com/Jaal-Yantra-Textiles/v2/issues/3090)) ([#3091](https://github.com/Jaal-Yantra-Textiles/v2/issues/3091)) ([af3ca1b](https://github.com/Jaal-Yantra-Textiles/v2/commit/af3ca1b530a60fb9aaed88ed0be6a6fb30a601f1))
* **partner-notify:** every ask to a maker reaches the bell and the phone, and a tapped push knows what it is about ([#3042](https://github.com/Jaal-Yantra-Textiles/v2/issues/3042)) ([3915b04](https://github.com/Jaal-Yantra-Textiles/v2/commit/3915b04966905918b22012ba6fc3039a69d21a99))
* **tenants:** file storage scoped to one partner ([#343](https://github.com/Jaal-Yantra-Textiles/v2/issues/343)) ([#3049](https://github.com/Jaal-Yantra-Textiles/v2/issues/3049)) ([6326354](https://github.com/Jaal-Yantra-Textiles/v2/commit/632635436bc499b4f958f84f52a73940d7ad6d2a))
* **partner-asks:** GET /partners/asks — everything waiting on a partner, read live ([#3041](https://github.com/Jaal-Yantra-Textiles/v2/issues/3041) slice 2) ([#3160](https://github.com/Jaal-Yantra-Textiles/v2/issues/3160)) ([465dadf](https://github.com/Jaal-Yantra-Textiles/v2/commit/465dadfb69208fc62f1de3e96db4c05dab09c9e6))
* **tenants:** global sign-on for a partner's dedicated instance ([#343](https://github.com/Jaal-Yantra-Textiles/v2/issues/343)) ([#3046](https://github.com/Jaal-Yantra-Textiles/v2/issues/3046)) ([e84118f](https://github.com/Jaal-Yantra-Textiles/v2/commit/e84118fd3f1a9185543132c4e5f1e3de54fc5473))
* **storefront-shell:** gradients (2-4 colours), heading colour, and staff store-media upload ([#3033](https://github.com/Jaal-Yantra-Textiles/v2/issues/3033)) ([#3170](https://github.com/Jaal-Yantra-Textiles/v2/issues/3170)) ([1cd4479](https://github.com/Jaal-Yantra-Textiles/v2/commit/1cd4479465bbdcb5a25fabac015f991023ad4bb4))
* **tenants:** JYT link — instances book couriers through JYT ([#343](https://github.com/Jaal-Yantra-Textiles/v2/issues/343)) ([#3054](https://github.com/Jaal-Yantra-Textiles/v2/issues/3054)) ([2022384](https://github.com/Jaal-Yantra-Textiles/v2/commit/20223845296161e72b728e5a60013e803d4d5dd5))
* **tenants:** JYT link — PayU through JYT for dedicated instances ([#343](https://github.com/Jaal-Yantra-Textiles/v2/issues/343)) ([#3055](https://github.com/Jaal-Yantra-Textiles/v2/issues/3055)) ([a7a4ec7](https://github.com/Jaal-Yantra-Textiles/v2/commit/a7a4ec7bf1e27a7c3c08f436d947b87cfefcc9d1))
* **payments:** JYT Stripe AU as the Australia default + fix Connect checkout ([#3085](https://github.com/Jaal-Yantra-Textiles/v2/issues/3085)) ([#3086](https://github.com/Jaal-Yantra-Textiles/v2/issues/3086)) ([af5f5ec](https://github.com/Jaal-Yantra-Textiles/v2/commit/af5f5ec67ec15c622e92cff826f482087be8cef1))
* **link:** JYT's own pages add the referral code to dedicated-store links ([#3062](https://github.com/Jaal-Yantra-Textiles/v2/issues/3062)) ([#3089](https://github.com/Jaal-Yantra-Textiles/v2/issues/3089)) ([c0e21f3](https://github.com/Jaal-Yantra-Textiles/v2/commit/c0e21f362d80c9ee17e448f1f32f8a7b466cc39b))
* **tenants:** move one shop address at a time to a dedicated instance ([#343](https://github.com/Jaal-Yantra-Textiles/v2/issues/343)) ([#3060](https://github.com/Jaal-Yantra-Textiles/v2/issues/3060)) ([5ada5d3](https://github.com/Jaal-Yantra-Textiles/v2/commit/5ada5d3cdf94fcef743c25188ddd1945b5b01103))
* **partners:** partner media library — own files, folders, attach, scoped per partner ([#3062](https://github.com/Jaal-Yantra-Textiles/v2/issues/3062)) ([#3113](https://github.com/Jaal-Yantra-Textiles/v2/issues/3113)) ([e854c85](https://github.com/Jaal-Yantra-Textiles/v2/commit/e854c858768772784070ee49f4f23ec297f7d170))
* **tenants:** partner Providers — own email or JYT default ([#343](https://github.com/Jaal-Yantra-Textiles/v2/issues/343)) ([#3051](https://github.com/Jaal-Yantra-Textiles/v2/issues/3051)) ([eb80b59](https://github.com/Jaal-Yantra-Textiles/v2/commit/eb80b598240b83aef6f5a45aeb59a4f677d67328))
* **production:** partner runs get their steps; partner-scoped task templates ([#3155](https://github.com/Jaal-Yantra-Textiles/v2/issues/3155)) ([2ccedfc](https://github.com/Jaal-Yantra-Textiles/v2/commit/2ccedfce68799e0f19d538ea36657287d13f1ac5)), closes [#3154](https://github.com/Jaal-Yantra-Textiles/v2/issues/3154) [#3157](https://github.com/Jaal-Yantra-Textiles/v2/issues/3157) [#3157](https://github.com/Jaal-Yantra-Textiles/v2/issues/3157)
* **tenants:** partner's own Delhivery account on a dedicated instance ([#343](https://github.com/Jaal-Yantra-Textiles/v2/issues/343)) ([#3061](https://github.com/Jaal-Yantra-Textiles/v2/issues/3061)) ([4c990ed](https://github.com/Jaal-Yantra-Textiles/v2/commit/4c990ed3cefe0684339cbd80fc6b262ba80a849a))
* **transit-loss:** producer chooses credit or a replacement for lost pieces, at JYT's cost ([#3153](https://github.com/Jaal-Yantra-Textiles/v2/issues/3153)) ([b1bd5aa](https://github.com/Jaal-Yantra-Textiles/v2/commit/b1bd5aafa5569f95334d8466724ee906da254933)), closes [#3141](https://github.com/Jaal-Yantra-Textiles/v2/issues/3141)
* **link:** production over the link, JYT side ([#3062](https://github.com/Jaal-Yantra-Textiles/v2/issues/3062) slice 4) ([#3125](https://github.com/Jaal-Yantra-Textiles/v2/issues/3125)) ([cdfac36](https://github.com/Jaal-Yantra-Textiles/v2/commit/cdfac368aae9493325568f30c498610d6dd7b3f7))
* **store:** production over the link, store side ([#3062](https://github.com/Jaal-Yantra-Textiles/v2/issues/3062) slice 4) ([#3140](https://github.com/Jaal-Yantra-Textiles/v2/issues/3140)) ([dd4a2c5](https://github.com/Jaal-Yantra-Textiles/v2/commit/dd4a2c5a72572d4ff5a16bf800cb5798430d14e4))
* **tenants:** referral retry, one included-parcel count, bought stock reaches stock ([#3062](https://github.com/Jaal-Yantra-Textiles/v2/issues/3062)) ([#3084](https://github.com/Jaal-Yantra-Textiles/v2/issues/3084)) ([dade2f4](https://github.com/Jaal-Yantra-Textiles/v2/commit/dade2f4250ae305c3ea67d94cf29ac392686c75b))
* **tenants:** run a dedicated partner instance on the jyt-tenants box ([#343](https://github.com/Jaal-Yantra-Textiles/v2/issues/343) slice 1) ([#3043](https://github.com/Jaal-Yantra-Textiles/v2/issues/3043)) ([331b813](https://github.com/Jaal-Yantra-Textiles/v2/commit/331b813213ad64fb2315fb8705e1d309b519dffe))
* **payouts:** run quality failures, rework first, a held part of each payout, and what a maker owes ([#3095](https://github.com/Jaal-Yantra-Textiles/v2/issues/3095)) ([#3100](https://github.com/Jaal-Yantra-Textiles/v2/issues/3100)) ([ac64843](https://github.com/Jaal-Yantra-Textiles/v2/commit/ac64843bed946f859b09de8a31949ea6222e36c9))
* **carriers:** run sent to a customer goes B2B only for a business buyer ([#2949](https://github.com/Jaal-Yantra-Textiles/v2/issues/2949)) ([#3053](https://github.com/Jaal-Yantra-Textiles/v2/issues/3053)) ([a28ed46](https://github.com/Jaal-Yantra-Textiles/v2/commit/a28ed46ac5c32672cf5355dfe9c66bcf2d5cce01))
* **carriers:** run transfers go B2B, to-pay GSTIN from records, DTDC B2B tracking poll ([#2949](https://github.com/Jaal-Yantra-Textiles/v2/issues/2949)) ([#3052](https://github.com/Jaal-Yantra-Textiles/v2/issues/3052)) ([c227644](https://github.com/Jaal-Yantra-Textiles/v2/commit/c2276449e775853be20d94032d41f237df04d201))
* **partner-ui:** shop screens use the partner's dedicated instance ([#343](https://github.com/Jaal-Yantra-Textiles/v2/issues/343)) ([#3047](https://github.com/Jaal-Yantra-Textiles/v2/issues/3047)) ([fad02a9](https://github.com/Jaal-Yantra-Textiles/v2/commit/fad02a96b838b9b89307f19cfcd9ba5c44ea0d7e))
* **storefront-shell:** staff edit a partner's store shell — read, ops, publish with a reason, versions, restore ([#3033](https://github.com/Jaal-Yantra-Textiles/v2/issues/3033)) ([#3158](https://github.com/Jaal-Yantra-Textiles/v2/issues/3158)) ([b500513](https://github.com/Jaal-Yantra-Textiles/v2/commit/b5005134ebc1351c9f158d9437080a6d0033ffd6))
* **partners:** store visitor analytics API + partner MCP tools ([#3062](https://github.com/Jaal-Yantra-Textiles/v2/issues/3062) slice 7) ([#3120](https://github.com/Jaal-Yantra-Textiles/v2/issues/3120)) ([b56c10b](https://github.com/Jaal-Yantra-Textiles/v2/commit/b56c10b412021840b034743839de21adf0c6f8fa))
* **shell:** style tokens, component overrides and a per-store drawing switch ([#3033](https://github.com/Jaal-Yantra-Textiles/v2/issues/3033) deep styling, slices 1-2) ([#3151](https://github.com/Jaal-Yantra-Textiles/v2/issues/3151)) ([02fe9ef](https://github.com/Jaal-Yantra-Textiles/v2/commit/02fe9efdb67c10dd236bddd657eb18f560646f8f))
* **producer-flow:** the producer sets where the maker's pieces go and receives them (workflow) ([#3111](https://github.com/Jaal-Yantra-Textiles/v2/issues/3111)) ([d53e5fd](https://github.com/Jaal-Yantra-Textiles/v2/commit/d53e5fd165fc76334f00f5417456864ad369b66d))
* **partner-android:** turn two-step sign-in on and off from Settings ([#3017](https://github.com/Jaal-Yantra-Textiles/v2/issues/3017)) ([10c9853](https://github.com/Jaal-Yantra-Textiles/v2/commit/10c98531cc015aa6b1d4ff675d31d0a202ac2d8c))
* **partner-ios:** turn two-step sign-in on and off from the app ([#3018](https://github.com/Jaal-Yantra-Textiles/v2/issues/3018)) ([74066ba](https://github.com/Jaal-Yantra-Textiles/v2/commit/74066bac5c7691b4d02b612637036e1a3a40772b))
* **partner-ui:** Waiting on you on Home + Security two-step text fix ([#3041](https://github.com/Jaal-Yantra-Textiles/v2/issues/3041)) ([#3161](https://github.com/Jaal-Yantra-Textiles/v2/issues/3161)) ([d49fc50](https://github.com/Jaal-Yantra-Textiles/v2/commit/d49fc50d3ebcffbf6bb7bf5fb13a3c30b538821f)), closes [#3002](https://github.com/Jaal-Yantra-Textiles/v2/issues/3002) [#3016](https://github.com/Jaal-Yantra-Textiles/v2/issues/3016)


### Performance Improvements

* **analytics:** load the IP-to-country database on first lookup, not at boot ([#3066](https://github.com/Jaal-Yantra-Textiles/v2/issues/3066)) ([8925c3e](https://github.com/Jaal-Yantra-Textiles/v2/commit/8925c3ebb7556107c178e359aa537127d46e45c3)), closes [#3063](https://github.com/Jaal-Yantra-Textiles/v2/issues/3063)
* **analytics:** replace geoip-lite with a small country-only database ([#3067](https://github.com/Jaal-Yantra-Textiles/v2/issues/3067)) ([3f33cca](https://github.com/Jaal-Yantra-Textiles/v2/commit/3f33cca5b2e09d8bf54f0deb492fbb168e08662a))

# [13.201.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.200.0...v13.201.0) (2026-12-24)


### Bug Fixes

* **partner-mcp:** list_products and get_product had no route behind them ([#3038](https://github.com/Jaal-Yantra-Textiles/v2/issues/3038)) ([cdbacef](https://github.com/Jaal-Yantra-Textiles/v2/commit/cdbacef7d1a95b791bdd82066efa77630e9696a9)), closes [#1907](https://github.com/Jaal-Yantra-Textiles/v2/issues/1907)


### Features

* **storefront-shell:** the store as a shell of typed elements, changed by checked operations ([#3033](https://github.com/Jaal-Yantra-Textiles/v2/issues/3033) slice 1) ([#3037](https://github.com/Jaal-Yantra-Textiles/v2/issues/3037)) ([17b1949](https://github.com/Jaal-Yantra-Textiles/v2/commit/17b194925907e84a9d1c57decffa138732c811f1))
* **storefront-shell:** versions, partner routes and partner MCP tools ([#3033](https://github.com/Jaal-Yantra-Textiles/v2/issues/3033)) ([#3039](https://github.com/Jaal-Yantra-Textiles/v2/issues/3039)) ([67d6a6d](https://github.com/Jaal-Yantra-Textiles/v2/commit/67d6a6da47080924cfa79d88d7b4648588c8a4f9))

# [13.200.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.199.0...v13.200.0) (2026-12-23)


### Bug Fixes

* **carriers:** B2B courier adapters handle what two real bookings showed ([#3027](https://github.com/Jaal-Yantra-Textiles/v2/issues/3027)) ([#3032](https://github.com/Jaal-Yantra-Textiles/v2/issues/3032)) ([5e1fe6d](https://github.com/Jaal-Yantra-Textiles/v2/commit/5e1fe6df51061c771d13ce30700dc3378a7fadf7)), closes [#2949](https://github.com/Jaal-Yantra-Textiles/v2/issues/2949)
* **auth:** forgot password works: pages on the main storefront, and the reset link only on addresses we control ([#3030](https://github.com/Jaal-Yantra-Textiles/v2/issues/3030)) ([d59d877](https://github.com/Jaal-Yantra-Textiles/v2/commit/d59d877bd551a5ee4f2783d113253b759088af66))


### Features

* **album-review:** "Copy details from previous" as its own action, and an Undo for joining photos ([#2909](https://github.com/Jaal-Yantra-Textiles/v2/issues/2909)) ([#3028](https://github.com/Jaal-Yantra-Textiles/v2/issues/3028)) ([9aa0973](https://github.com/Jaal-Yantra-Textiles/v2/commit/9aa097319fad153ae7fe65d22115fea14c5dce68))
* **partner-ui:** design page shows the next step, a board view, and one form for every stage ([#2947](https://github.com/Jaal-Yantra-Textiles/v2/issues/2947)) ([#3029](https://github.com/Jaal-Yantra-Textiles/v2/issues/3029)) ([178adeb](https://github.com/Jaal-Yantra-Textiles/v2/commit/178adeb01b84d32e850c5f31f05afab1a63f3983))
* **store-credit:** partner and admin screens to give, list and cancel customer credit ([#3034](https://github.com/Jaal-Yantra-Textiles/v2/issues/3034)) ([bf5c405](https://github.com/Jaal-Yantra-Textiles/v2/commit/bf5c405276793c243da9f2eb2eb0bd70c6a78583))
* **store-credits:** partner credits for their own store, JYT network credit, partner opt-out (backend) ([#3031](https://github.com/Jaal-Yantra-Textiles/v2/issues/3031)) ([e32f809](https://github.com/Jaal-Yantra-Textiles/v2/commit/e32f809cab51d6203e26734d4055f9e3eb780a1a))
* **storefront:** use store credit at checkout and see it in the account ([#3035](https://github.com/Jaal-Yantra-Textiles/v2/issues/3035)) ([d5f7e3a](https://github.com/Jaal-Yantra-Textiles/v2/commit/d5f7e3a34cd37638661d48b56e5018888aeaf8fc))

# [13.199.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.198.0...v13.199.0) (2026-12-23)


### Features

* **album-review:** fabric review links, drafts into the partner's store, app notification, move photos between folders ([#3023](https://github.com/Jaal-Yantra-Textiles/v2/issues/3023)) ([7449dc7](https://github.com/Jaal-Yantra-Textiles/v2/commit/7449dc795011e437df321b5ae1e0f222938ab4e7))
* **partner-mcp:** production plan + JYT fabric tools, amend a sent estimate request, and recipes ([#2947](https://github.com/Jaal-Yantra-Textiles/v2/issues/2947), [#2956](https://github.com/Jaal-Yantra-Textiles/v2/issues/2956)) ([#3022](https://github.com/Jaal-Yantra-Textiles/v2/issues/3022)) ([4e6e58d](https://github.com/Jaal-Yantra-Textiles/v2/commit/4e6e58dadf12fa80382581bd7d37024cc401de17))
* **partners:** record when each partner login last signed in and was last active, and show it to staff ([#3024](https://github.com/Jaal-Yantra-Textiles/v2/issues/3024)) ([74556f8](https://github.com/Jaal-Yantra-Textiles/v2/commit/74556f85d99c0f3a4e586c4ccc64ff170ff79795))
* **album-review:** staff club photos and prefill answers before the partner answers ([#2909](https://github.com/Jaal-Yantra-Textiles/v2/issues/2909)) ([#3026](https://github.com/Jaal-Yantra-Textiles/v2/issues/3026)) ([3fe333c](https://github.com/Jaal-Yantra-Textiles/v2/commit/3fe333c4011e46a69595854e23b1a9937430b805))
* **production-runs:** staff set where a run's goods go; makers send them onwards from the phone apps ([#3025](https://github.com/Jaal-Yantra-Textiles/v2/issues/3025)) ([008b240](https://github.com/Jaal-Yantra-Textiles/v2/commit/008b2402beeacd02994f64a5b98266d812330e4d))

# [13.198.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.197.0...v13.198.0) (2026-12-23)


### Features

* **producer-bills:** JYT can waive a bill step; the bill stays and the step is recorded as waived ([#2753](https://github.com/Jaal-Yantra-Textiles/v2/issues/2753)) ([#3020](https://github.com/Jaal-Yantra-Textiles/v2/issues/3020)) ([0601d3d](https://github.com/Jaal-Yantra-Textiles/v2/commit/0601d3d21c80da0e2672e4dba3ac53dcad559d2f))
* **storefront:** sign in with a code sent to your email (no password) ([#3021](https://github.com/Jaal-Yantra-Textiles/v2/issues/3021)) ([730e917](https://github.com/Jaal-Yantra-Textiles/v2/commit/730e9179f1e25fd87af11a8aa5304e833e6ea4cd))

# [13.197.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.196.0...v13.197.0) (2026-12-22)


### Bug Fixes

* **partner-ui:** a product in review reads 'Waiting for review', not 'Proposed' ([#3013](https://github.com/Jaal-Yantra-Textiles/v2/issues/3013)) ([127f82c](https://github.com/Jaal-Yantra-Textiles/v2/commit/127f82c6c7ba491db986cdc142ac4727a32d2ebe))
* **pending-work:** parcels the courier delivered but nobody counted show on the board ([#3010](https://github.com/Jaal-Yantra-Textiles/v2/issues/3010)) ([51c2509](https://github.com/Jaal-Yantra-Textiles/v2/commit/51c2509e9770bd0edc2c380ec4bd40e02c8fe4ea))


### Features

* **size-sheet:** a run's size sheet as a PDF the server makes ([#3008](https://github.com/Jaal-Yantra-Textiles/v2/issues/3008)) ([#3009](https://github.com/Jaal-Yantra-Textiles/v2/issues/3009)) ([adb2ed5](https://github.com/Jaal-Yantra-Textiles/v2/commit/adb2ed5dde50e74638fa92b2c5ca04154185875f))
* **admin-mcp:** accept and start a production run for a partner ([#3011](https://github.com/Jaal-Yantra-Textiles/v2/issues/3011)) ([cf9f98e](https://github.com/Jaal-Yantra-Textiles/v2/commit/cf9f98e2bcf38c44f23076a8ef7b1cbdffd88620))
* **partner-coupons:** JYT coupons work in a partner's store only if the partner switches it on ([#3014](https://github.com/Jaal-Yantra-Textiles/v2/issues/3014)) ([#3019](https://github.com/Jaal-Yantra-Textiles/v2/issues/3019)) ([1390a42](https://github.com/Jaal-Yantra-Textiles/v2/commit/1390a42487338a99ae2699656ff9491786e11f48))
* **pending-work:** parcels nothing tracks wait on the board to be marked delivered ([#2858](https://github.com/Jaal-Yantra-Textiles/v2/issues/2858)) ([#3007](https://github.com/Jaal-Yantra-Textiles/v2/issues/3007)) ([1efa500](https://github.com/Jaal-Yantra-Textiles/v2/commit/1efa5005745ff33fe66e5f7d7f2bdd70a8b2865f)), closes [#176](https://github.com/Jaal-Yantra-Textiles/v2/issues/176) [#196](https://github.com/Jaal-Yantra-Textiles/v2/issues/196)
* **partner-coupons:** partners make coupons that work only in their own store ([#3014](https://github.com/Jaal-Yantra-Textiles/v2/issues/3014)) ([#3015](https://github.com/Jaal-Yantra-Textiles/v2/issues/3015)) ([d59f09a](https://github.com/Jaal-Yantra-Textiles/v2/commit/d59f09a829d007cbddace3f4cf5dfb66e06001fe))
* **production-runs:** the run page says when its cloth is not counted in ([#3012](https://github.com/Jaal-Yantra-Textiles/v2/issues/3012)) ([568e7fd](https://github.com/Jaal-Yantra-Textiles/v2/commit/568e7fd12cd02cc35bf0a11746ff73892ace0764))

# [13.196.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.195.0...v13.196.0) (2026-12-22)


### Bug Fixes

* **partner-ui:** product create shrinks photos and shows the upload, so Publish is never a dead button ([#2998](https://github.com/Jaal-Yantra-Textiles/v2/issues/2998)) ([5d34403](https://github.com/Jaal-Yantra-Textiles/v2/commit/5d34403d4216dbe9927ff7dd536e4422b646544c))
* **partner-ui:** product forms name what is wrong, refuse files that cannot work, Quick add shrinks photos ([#2999](https://github.com/Jaal-Yantra-Textiles/v2/issues/2999)) ([71d5ad2](https://github.com/Jaal-Yantra-Textiles/v2/commit/71d5ad2c0fd68ad207d10a5e78a8205fd3451eea))
* **partner-apps:** sign-up wizard like the web, iOS sign-up and login in the Android look ([#2993](https://github.com/Jaal-Yantra-Textiles/v2/issues/2993)) ([0aabd00](https://github.com/Jaal-Yantra-Textiles/v2/commit/0aabd0014f723507060a2490fcf8e9c591e28c52))
* **partner-ui:** the product page's Edit media form shrinks photos and counts the upload ([#2948](https://github.com/Jaal-Yantra-Textiles/v2/issues/2948)) ([#3003](https://github.com/Jaal-Yantra-Textiles/v2/issues/3003)) ([34cb3bc](https://github.com/Jaal-Yantra-Textiles/v2/commit/34cb3bc94d0c35e4b02540f0b3120af6a588e4f5)), closes [#2998](https://github.com/Jaal-Yantra-Textiles/v2/issues/2998) [#2999](https://github.com/Jaal-Yantra-Textiles/v2/issues/2999)


### Features

* **partner-apps:** ask for the two-step code when signing in (iOS + Android) ([#2717](https://github.com/Jaal-Yantra-Textiles/v2/issues/2717)) ([#3002](https://github.com/Jaal-Yantra-Textiles/v2/issues/3002)) ([d2377dc](https://github.com/Jaal-Yantra-Textiles/v2/commit/d2377dccc1aa633288ece52ff9b83d5fd7df9284))
* **jyt-materials:** cancelled work with part-cut fabric, the producer pays for the cut metres only ([#2990](https://github.com/Jaal-Yantra-Textiles/v2/issues/2990)) ([#3001](https://github.com/Jaal-Yantra-Textiles/v2/issues/3001)) ([31e65d1](https://github.com/Jaal-Yantra-Textiles/v2/commit/31e65d121603730a94dd3980f1e27f845fe23ce6))
* **partner-apps:** change the maker's pay on a drop-ship product (iOS + Android) ([#3000](https://github.com/Jaal-Yantra-Textiles/v2/issues/3000)) ([b02e4fe](https://github.com/Jaal-Yantra-Textiles/v2/commit/b02e4fe1b0aba70f2b9e933d614edb6ba6bd8120)), closes [#2995](https://github.com/Jaal-Yantra-Textiles/v2/issues/2995)
* **#2990:** JYT materials for producers (attach to a design, on account, maker count, consumption) ([#2991](https://github.com/Jaal-Yantra-Textiles/v2/issues/2991)) ([cbf5c32](https://github.com/Jaal-Yantra-Textiles/v2/commit/cbf5c321b946c41f618ec7c8e0e79a4f4da771e2)), closes [#2990](https://github.com/Jaal-Yantra-Textiles/v2/issues/2990) [#2990](https://github.com/Jaal-Yantra-Textiles/v2/issues/2990) [#2990](https://github.com/Jaal-Yantra-Textiles/v2/issues/2990) [#2990](https://github.com/Jaal-Yantra-Textiles/v2/issues/2990) [#2990](https://github.com/Jaal-Yantra-Textiles/v2/issues/2990) [#2990](https://github.com/Jaal-Yantra-Textiles/v2/issues/2990) [#2990](https://github.com/Jaal-Yantra-Textiles/v2/issues/2990) [#2990](https://github.com/Jaal-Yantra-Textiles/v2/issues/2990)
* **partner-apps:** open and edit products, add with all steps, ship from a maker (iOS + Android) ([#2995](https://github.com/Jaal-Yantra-Textiles/v2/issues/2995)) ([8f6405f](https://github.com/Jaal-Yantra-Textiles/v2/commit/8f6405f64935b4a308d803ed4b9162cd9cad6823)), closes [#2745](https://github.com/Jaal-Yantra-Textiles/v2/issues/2745) [#2992](https://github.com/Jaal-Yantra-Textiles/v2/issues/2992)
* **partner-mcp:** partner MCP over OAuth for ChatGPT and Claude connectors, plus stage tools ([#2937](https://github.com/Jaal-Yantra-Textiles/v2/issues/2937)) ([#2994](https://github.com/Jaal-Yantra-Textiles/v2/issues/2994)) ([d60fc70](https://github.com/Jaal-Yantra-Textiles/v2/commit/d60fc70015ef9865c60ecfd7226c6cbf229728bc))
* **dropship:** samples a maker ships go abroad by letter post, added by itself ([#3004](https://github.com/Jaal-Yantra-Textiles/v2/issues/3004)) ([#3005](https://github.com/Jaal-Yantra-Textiles/v2/issues/3005)) ([e469a77](https://github.com/Jaal-Yantra-Textiles/v2/commit/e469a77d68815ae6f65e1743577cc27301e6ce5b)), closes [#196](https://github.com/Jaal-Yantra-Textiles/v2/issues/196)
* **partners:** two-step sign-in with an authenticator app for the partner web app ([#2997](https://github.com/Jaal-Yantra-Textiles/v2/issues/2997)) ([0db5b64](https://github.com/Jaal-Yantra-Textiles/v2/commit/0db5b6440005859679ec89fea3bc73f4538d2b6f))
* **customs:** visual flow fills HSN code, origin and material on products ([#2989](https://github.com/Jaal-Yantra-Textiles/v2/issues/2989)) ([0fc1c21](https://github.com/Jaal-Yantra-Textiles/v2/commit/0fc1c21338a32efa6fb13d3655fe14d304ca2bfb))

# [13.195.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.194.2...v13.195.0) (2026-12-21)


### Features

* **partner-ui:** product create shows shared options and the set shipping profile ([#2992](https://github.com/Jaal-Yantra-Textiles/v2/issues/2992)) ([3c42871](https://github.com/Jaal-Yantra-Textiles/v2/commit/3c4287106ca31f2ea9338724f4f3814ec4b673d8)), closes [#1983](https://github.com/Jaal-Yantra-Textiles/v2/issues/1983) [#2935](https://github.com/Jaal-Yantra-Textiles/v2/issues/2935)

## [13.194.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.194.1...v13.194.2) (2026-12-20)


### Bug Fixes

* **tax:** India GST by price paid per piece — in-gst tax provider ([#2973](https://github.com/Jaal-Yantra-Textiles/v2/issues/2973)) ([#2976](https://github.com/Jaal-Yantra-Textiles/v2/issues/2976)) ([434cb88](https://github.com/Jaal-Yantra-Textiles/v2/commit/434cb8801bd1f119798d79a39f79c04fdd52fcf4))

## [13.194.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.194.0...v13.194.1) (2026-12-20)


### Bug Fixes

* **quotes:** quote a buyer who already belongs to another store ([#2987](https://github.com/Jaal-Yantra-Textiles/v2/issues/2987)) ([c03a7f3](https://github.com/Jaal-Yantra-Textiles/v2/commit/c03a7f33f503c70a98f87a411b5f9828466be292))

# [13.194.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.193.0...v13.194.0) (2026-12-20)


### Bug Fixes

* **partner-ui:** order page crash after an edit removed an item; no admin user lookups ([#2972](https://github.com/Jaal-Yantra-Textiles/v2/issues/2972)) ([08015d6](https://github.com/Jaal-Yantra-Textiles/v2/commit/08015d62f24541da5ef69ee4d51f483267832da2))
* **partner-ui:** quote page crashed on a buyer list with an empty row ([#2977](https://github.com/Jaal-Yantra-Textiles/v2/issues/2977)) ([f291d60](https://github.com/Jaal-Yantra-Textiles/v2/commit/f291d60f89c175059a8e6cafd3059862850f63e4))


### Features

* **quotes:** buyer picks optional extras on the storefront quote link; admin shows them ([#2981](https://github.com/Jaal-Yantra-Textiles/v2/issues/2981)) ([#2982](https://github.com/Jaal-Yantra-Textiles/v2/issues/2982)) ([12b66bb](https://github.com/Jaal-Yantra-Textiles/v2/commit/12b66bb2126ee9fe2b9c42e0cb330c2ca2137a6e))
* **carriers:** carrier rate cards in the DB, B2B above 10 kg, DTDC contract loader ([#2949](https://github.com/Jaal-Yantra-Textiles/v2/issues/2949)) ([#2971](https://github.com/Jaal-Yantra-Textiles/v2/issues/2971)) ([b6a731c](https://github.com/Jaal-Yantra-Textiles/v2/commit/b6a731c9a57a27509b159de2749c15e4af469427))
* **quotes:** optional extras the buyer can pick on a quote ([#2981](https://github.com/Jaal-Yantra-Textiles/v2/issues/2981)) ([f318886](https://github.com/Jaal-Yantra-Textiles/v2/commit/f3188865a180407dfb740c6b08f576238c2cb396))
* **partner-apps:** Quotes list + detail on iOS and Android ([#2948](https://github.com/Jaal-Yantra-Textiles/v2/issues/2948)) ([#2978](https://github.com/Jaal-Yantra-Textiles/v2/issues/2978)) ([81dd8bc](https://github.com/Jaal-Yantra-Textiles/v2/commit/81dd8bc0c2d1365381bbc91a586e49dd47fbb1fb))

# [13.193.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.192.0...v13.193.0) (2026-12-20)


### Features

* **design-emails:** approval button on completed runs; short welcome for returning customers ([#2954](https://github.com/Jaal-Yantra-Textiles/v2/issues/2954)) ([e7b3739](https://github.com/Jaal-Yantra-Textiles/v2/commit/e7b373956ba25ac542c05767a514d05a01bf181a)), closes [#2952](https://github.com/Jaal-Yantra-Textiles/v2/issues/2952) [#2463](https://github.com/Jaal-Yantra-Textiles/v2/issues/2463)
* **briefs:** the hand work inside a step's price, as days at a day rate ([#2608](https://github.com/Jaal-Yantra-Textiles/v2/issues/2608)) ([#2960](https://github.com/Jaal-Yantra-Textiles/v2/issues/2960)) ([67e284b](https://github.com/Jaal-Yantra-Textiles/v2/commit/67e284b6fc502f3b0a0ffe054b5f6b63e1ac4b07))

# [13.192.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.191.0...v13.192.0) (2026-12-19)


### Bug Fixes

* **visual-flows:** a flow start goes to the notifications feed, not email ([#2907](https://github.com/Jaal-Yantra-Textiles/v2/issues/2907)) ([c4a4304](https://github.com/Jaal-Yantra-Textiles/v2/commit/c4a4304f9f81ecec4ec4e4361a440258ff9165b2)), closes [#418](https://github.com/Jaal-Yantra-Textiles/v2/issues/418)
* **runs:** admin run notices name the design and partner, and link the run ([#2908](https://github.com/Jaal-Yantra-Textiles/v2/issues/2908)) ([8a74043](https://github.com/Jaal-Yantra-Textiles/v2/commit/8a7404359c12ebfc7b60e492c3def11609bfdc78))
* **partner-ui:** album link never bounces to login; photo shimmer; keeps place on refresh ([#2909](https://github.com/Jaal-Yantra-Textiles/v2/issues/2909)) ([#2911](https://github.com/Jaal-Yantra-Textiles/v2/issues/2911)) ([15e9f73](https://github.com/Jaal-Yantra-Textiles/v2/commit/15e9f7380d76612eef0990f2ed85056a5405314d))
* **partner-apps:** Home ask bar lets go of focus; iOS welcome line no longer clipped ([#2933](https://github.com/Jaal-Yantra-Textiles/v2/issues/2933)) ([a2852a5](https://github.com/Jaal-Yantra-Textiles/v2/commit/a2852a53bbf2aba705476ba4cff05ec39a5085b1))
* **storefront:** redirects go to the buyer's host, not 0.0.0.0:8001 ([#2636](https://github.com/Jaal-Yantra-Textiles/v2/issues/2636)) ([#2906](https://github.com/Jaal-Yantra-Textiles/v2/issues/2906)) ([e3837fe](https://github.com/Jaal-Yantra-Textiles/v2/commit/e3837feff0d0e1feac0c6aff08774712d984d48a)), closes [#44](https://github.com/Jaal-Yantra-Textiles/v2/issues/44)
* **partner-ui:** Render build — declare @internationalized/date for @medusajs/ui ([#2929](https://github.com/Jaal-Yantra-Textiles/v2/issues/2929)) ([4c0e282](https://github.com/Jaal-Yantra-Textiles/v2/commit/4c0e282a1a4aa03c921f24486bf8129297de2b9e)), closes [#2921](https://github.com/Jaal-Yantra-Textiles/v2/issues/2921)


### Features

* **partner-apps:** answer album photos in the Android and iOS apps ([#2909](https://github.com/Jaal-Yantra-Textiles/v2/issues/2909)) ([#2912](https://github.com/Jaal-Yantra-Textiles/v2/issues/2912)) ([2e76139](https://github.com/Jaal-Yantra-Textiles/v2/commit/2e7613927a306bbb040ee0e91bc381a8560e2a28))
* **media:** ask a partner about an album's photos on a one-tap link ([#2909](https://github.com/Jaal-Yantra-Textiles/v2/issues/2909)) ([#2910](https://github.com/Jaal-Yantra-Textiles/v2/issues/2910)) ([58d2213](https://github.com/Jaal-Yantra-Textiles/v2/commit/58d2213b9d2f7e75e68f43b8837028decded4132))
* **mcp:** attach_payout_documents — add bill photos / receipts to an existing payout ([#2897](https://github.com/Jaal-Yantra-Textiles/v2/issues/2897)) ([62ff785](https://github.com/Jaal-Yantra-Textiles/v2/commit/62ff7858ad0f8d1010ba14656552601dae73d1c5))
* **partner-ui:** Capabilities rates and samples edit in a right drawer, not on the page ([#2925](https://github.com/Jaal-Yantra-Textiles/v2/issues/2925)) ([#2926](https://github.com/Jaal-Yantra-Textiles/v2/issues/2926)) ([e692602](https://github.com/Jaal-Yantra-Textiles/v2/commit/e692602ee4721d9654aafcaf0cda9355489ab975)), closes [#2923](https://github.com/Jaal-Yantra-Textiles/v2/issues/2923) [#2923](https://github.com/Jaal-Yantra-Textiles/v2/issues/2923)
* **partner-ui:** catch up dashboard core to Medusa 2.18.0 ([#2915](https://github.com/Jaal-Yantra-Textiles/v2/issues/2915) step 1) ([#2921](https://github.com/Jaal-Yantra-Textiles/v2/issues/2921)) ([14df38d](https://github.com/Jaal-Yantra-Textiles/v2/commit/14df38d8b77613f160175de97324f0c34d656de3))
* **partner-ios:** create an order for a buyer, then take payment and ship ([#2919](https://github.com/Jaal-Yantra-Textiles/v2/issues/2919)) ([5616317](https://github.com/Jaal-Yantra-Textiles/v2/commit/5616317366b7351719ac379828c9a6e9f95dc8bc)), closes [#2918](https://github.com/Jaal-Yantra-Textiles/v2/issues/2918) [#2917](https://github.com/Jaal-Yantra-Textiles/v2/issues/2917)
* **admin:** create or hand over a design as a partner's OWN design (owner_partner_id) ([#2932](https://github.com/Jaal-Yantra-Textiles/v2/issues/2932)) ([a75122c](https://github.com/Jaal-Yantra-Textiles/v2/commit/a75122cc75119897c637e7425f057144a36ed860))
* **partners:** draft orders for sellers, then payment link or mark paid ([#2918](https://github.com/Jaal-Yantra-Textiles/v2/issues/2918)) ([d0214ac](https://github.com/Jaal-Yantra-Textiles/v2/commit/d0214acf41122fd8042b3033bed6b7a44dd955be))
* **production-runs:** every run completion emails the design's customer; admin can send it by hand ([#2934](https://github.com/Jaal-Yantra-Textiles/v2/issues/2934)) ([e7c688f](https://github.com/Jaal-Yantra-Textiles/v2/commit/e7c688fb23b358119b786bd37f6966280e0c5d34))
* **partner-ui:** loading screen while the app code downloads ([#2909](https://github.com/Jaal-Yantra-Textiles/v2/issues/2909)) ([#2914](https://github.com/Jaal-Yantra-Textiles/v2/issues/2914)) ([ea67cc1](https://github.com/Jaal-Yantra-Textiles/v2/commit/ea67cc19c5e05ec873b40503ba046a3689a2fb25))
* **partner-ios:** native Assistant chat screen ([#2927](https://github.com/Jaal-Yantra-Textiles/v2/issues/2927)) ([3535115](https://github.com/Jaal-Yantra-Textiles/v2/commit/3535115061ad41be93f160e3be759f5cd5bb9cca))
* **partner-ios:** one Orders tab for every kind of order; Home checklist stops flashing ([#2917](https://github.com/Jaal-Yantra-Textiles/v2/issues/2917)) ([66c649d](https://github.com/Jaal-Yantra-Textiles/v2/commit/66c649d110c38310d578420b3d4ae5217a2a40b1))
* **partner-android:** one Orders tab for every kind of order; Home checklist stops flashing ([#2920](https://github.com/Jaal-Yantra-Textiles/v2/issues/2920)) ([2933411](https://github.com/Jaal-Yantra-Textiles/v2/commit/2933411a5f997b81504929a3b281a08b813eb8df)), closes [#2917](https://github.com/Jaal-Yantra-Textiles/v2/issues/2917)
* **storefront:** round colour swatches on the main store + point shared storefront at merged main ([#2900](https://github.com/Jaal-Yantra-Textiles/v2/issues/2900)) ([#2904](https://github.com/Jaal-Yantra-Textiles/v2/issues/2904)) ([4458850](https://github.com/Jaal-Yantra-Textiles/v2/commit/44588505c9e95d1b825ed8fc580b92895c32247d)), closes [nextjs-starter-medusa#82](https://github.com/nextjs-starter-medusa/issues/82) [#82](https://github.com/Jaal-Yantra-Textiles/v2/issues/82)
* **orders:** scheduled courier booking + our own branded label ([#2900](https://github.com/Jaal-Yantra-Textiles/v2/issues/2900)) ([#2903](https://github.com/Jaal-Yantra-Textiles/v2/issues/2903)) ([c3fcb6f](https://github.com/Jaal-Yantra-Textiles/v2/commit/c3fcb6ffed3549ffe47201e59f5c6547e9e87bf0))
* **partner-ui:** sidebar spacing after 2.18; Getting started + Quick settings as cards; blurred terms backdrop ([#2924](https://github.com/Jaal-Yantra-Textiles/v2/issues/2924)) ([a0de97e](https://github.com/Jaal-Yantra-Textiles/v2/commit/a0de97ec015ea9196d56d3f658643cf21d6f771d))
* **media:** turn a partner's album answers into draft products ([#2909](https://github.com/Jaal-Yantra-Textiles/v2/issues/2909)) ([#2916](https://github.com/Jaal-Yantra-Textiles/v2/issues/2916)) ([da46d74](https://github.com/Jaal-Yantra-Textiles/v2/commit/da46d74f763371af2d8571c243fa1c1c1c2a0df7)), closes [#1983](https://github.com/Jaal-Yantra-Textiles/v2/issues/1983)


### Reverts

* **partner-ui:** remove the grey loading screen ([#2914](https://github.com/Jaal-Yantra-Textiles/v2/issues/2914)) ([#2923](https://github.com/Jaal-Yantra-Textiles/v2/issues/2923)) ([5a988d0](https://github.com/Jaal-Yantra-Textiles/v2/commit/5a988d02387adf8220a265184d87f9e2b0b03276)), closes [#2922](https://github.com/Jaal-Yantra-Textiles/v2/issues/2922) [#2922](https://github.com/Jaal-Yantra-Textiles/v2/issues/2922)

# [13.191.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.190.0...v13.191.0) (2026-12-18)


### Bug Fixes

* **partners:** add-admin says whether the welcome email went out; picker greys out people on other partners ([#1856](https://github.com/Jaal-Yantra-Textiles/v2/issues/1856)) ([#2893](https://github.com/Jaal-Yantra-Textiles/v2/issues/2893)) ([37c3134](https://github.com/Jaal-Yantra-Textiles/v2/commit/37c313430ad21c35915e648760a8f515617985a1))
* **theme-kits:** Soft Linen defaults the menu bar to bordered ([#2636](https://github.com/Jaal-Yantra-Textiles/v2/issues/2636)) ([#2895](https://github.com/Jaal-Yantra-Textiles/v2/issues/2895)) ([b2ec8f1](https://github.com/Jaal-Yantra-Textiles/v2/commit/b2ec8f17eac16cbcf3c2de9f18e659bd8df58d3a))
* **admin:** switches no longer squash into a circle next to long text ([#2894](https://github.com/Jaal-Yantra-Textiles/v2/issues/2894)) ([110b041](https://github.com/Jaal-Yantra-Textiles/v2/commit/110b041295612b87d60cdbefa8cd6fb5aa36e7e5))


### Features

* **transfers:** book a courier for a material transfer; Delivered counts it in (opt-in) ([#2902](https://github.com/Jaal-Yantra-Textiles/v2/issues/2902)) ([c6323ee](https://github.com/Jaal-Yantra-Textiles/v2/commit/c6323ee90203e8a81d61a47470fb781224530225))

# [13.190.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.189.0...v13.190.0) (2026-12-17)


### Features

* **partners:** every partner login and individual partner has its person ([#2886](https://github.com/Jaal-Yantra-Textiles/v2/issues/2886) S1) ([#2888](https://github.com/Jaal-Yantra-Textiles/v2/issues/2888)) ([b5828d6](https://github.com/Jaal-Yantra-Textiles/v2/commit/b5828d66ffe6849b35c3dcc1d52e519eb99581f2))
* **admin:** partner page tidy-up; the partner graph can add admins, payment methods and people ([#1856](https://github.com/Jaal-Yantra-Textiles/v2/issues/1856)) ([#2891](https://github.com/Jaal-Yantra-Textiles/v2/issues/2891)) ([f1cdc21](https://github.com/Jaal-Yantra-Textiles/v2/commit/f1cdc21e72b971b695b1f27dc40ee7ece213ca83)), closes [#1867](https://github.com/Jaal-Yantra-Textiles/v2/issues/1867)

# [13.189.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.188.0...v13.189.0) (2026-12-17)


### Features

* **storefront:** how it's made, makers, FAQ, lookbook home sections ([#2636](https://github.com/Jaal-Yantra-Textiles/v2/issues/2636)) ([#2889](https://github.com/Jaal-Yantra-Textiles/v2/issues/2889)) ([2bd044c](https://github.com/Jaal-Yantra-Textiles/v2/commit/2bd044c4436d85240baf026d3dcb6f1ec85e1ad7)), closes [Jaal-Yantra-Textiles/nextjs-starter-medusa#77](https://github.com/Jaal-Yantra-Textiles/nextjs-starter-medusa/issues/77)
* **storefront:** style kits, header layouts, sub-links; theme saves store exactly what was sent ([#2636](https://github.com/Jaal-Yantra-Textiles/v2/issues/2636)) ([#2885](https://github.com/Jaal-Yantra-Textiles/v2/issues/2885)) ([6bfae46](https://github.com/Jaal-Yantra-Textiles/v2/commit/6bfae46ef905580777312b04cbf8baea3cce0da8)), closes [#76](https://github.com/Jaal-Yantra-Textiles/v2/issues/76)

# [13.188.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.187.0...v13.188.0) (2026-12-16)


### Features

* **storefront:** apex-allowed endpoint so a new bare domain needs no SSH ([#2636](https://github.com/Jaal-Yantra-Textiles/v2/issues/2636)) ([#2883](https://github.com/Jaal-Yantra-Textiles/v2/issues/2883)) ([0e64b2b](https://github.com/Jaal-Yantra-Textiles/v2/commit/0e64b2b956835290b06b8e8f2b5a733d49e011f2))

# [13.187.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.186.0...v13.187.0) (2026-12-16)


### Bug Fixes

* **deployment:** storefront status reads the router worker from zone routes ([#2636](https://github.com/Jaal-Yantra-Textiles/v2/issues/2636)) ([#2882](https://github.com/Jaal-Yantra-Textiles/v2/issues/2882)) ([f4d9e98](https://github.com/Jaal-Yantra-Textiles/v2/commit/f4d9e98af709198d8f5f1327e490e98ff0b87eb2))


### Features

* **mcp:** add_inventory_order_charge tool; adding a discount checks live payouts ([#2879](https://github.com/Jaal-Yantra-Textiles/v2/issues/2879)) ([c1ba2d1](https://github.com/Jaal-Yantra-Textiles/v2/commit/c1ba2d149f21db4de4cedff4e8a2ee45630fed5c))

# [13.186.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.185.1...v13.186.0) (2026-12-16)


### Bug Fixes

* **payouts:** "Who to pay" ignores rounding, prepaid goods, test partners and store orders already paid ([#2815](https://github.com/Jaal-Yantra-Textiles/v2/issues/2815)) ([dcbee8e](https://github.com/Jaal-Yantra-Textiles/v2/commit/dcbee8eb1621d455ae2cf89f8c243999513f2c48)), closes [#79](https://github.com/Jaal-Yantra-Textiles/v2/issues/79) [#79](https://github.com/Jaal-Yantra-Textiles/v2/issues/79)
* **storefront:** /store timed out on Vercel — tag list fetched full products ([#2528](https://github.com/Jaal-Yantra-Textiles/v2/issues/2528)) ([6652823](https://github.com/Jaal-Yantra-Textiles/v2/commit/665282371f3a653955731555179b29da56095496))
* **tests:** 144 integration specs stop undercutting the 90s app-boot floor ([#2494](https://github.com/Jaal-Yantra-Textiles/v2/issues/2494)) ([#2752](https://github.com/Jaal-Yantra-Textiles/v2/issues/2752)) ([1450502](https://github.com/Jaal-Yantra-Textiles/v2/commit/145050212a9fbfef354b9fcf7c314b6e6e61bd22))
* **email:** a bounced or spam-marked email is marked failed and shows up in the admin feed ([#2743](https://github.com/Jaal-Yantra-Textiles/v2/issues/2743)) ([ef9bc3f](https://github.com/Jaal-Yantra-Textiles/v2/commit/ef9bc3f2e26701c92cc99d1beab7887401db0e73)), closes [#182](https://github.com/Jaal-Yantra-Textiles/v2/issues/182)
* **payu:** a checkout payment's webhook completes its cart, so a lost redirect cannot leave money without an order ([#2742](https://github.com/Jaal-Yantra-Textiles/v2/issues/2742)) ([e9f9eed](https://github.com/Jaal-Yantra-Textiles/v2/commit/e9f9eedb4f61597ae49f6776deba953100f5437f)), closes [nextjs-starter-medusa#64](https://github.com/nextjs-starter-medusa/issues/64) [#182](https://github.com/Jaal-Yantra-Textiles/v2/issues/182)
* **#2532:** a corrected seller address or GSTIN can trigger a tax invoice reissue ([#2539](https://github.com/Jaal-Yantra-Textiles/v2/issues/2539)) ([b11b3e5](https://github.com/Jaal-Yantra-Textiles/v2/commit/b11b3e5d560da21e27a0755538cb64d3d433b9f5)), closes [#2532](https://github.com/Jaal-Yantra-Textiles/v2/issues/2532)
* **shipping:** a customer order can be booked with DTDC from the fulfilment's address ([#2747](https://github.com/Jaal-Yantra-Textiles/v2/issues/2747)) ([8388368](https://github.com/Jaal-Yantra-Textiles/v2/commit/8388368203290d77cca75784f89d68319f78a89d)), closes [#2745](https://github.com/Jaal-Yantra-Textiles/v2/issues/2745)
* **checkout:** a design order's cart cannot change region ([#2646](https://github.com/Jaal-Yantra-Textiles/v2/issues/2646)) ([#2651](https://github.com/Jaal-Yantra-Textiles/v2/issues/2651)) ([f46e8b6](https://github.com/Jaal-Yantra-Textiles/v2/commit/f46e8b67e569d421d3895d3c1a6dd3e487b44695))
* **partner-push:** a device token belongs to one partner — registering it drops other partners' rows ([#2623](https://github.com/Jaal-Yantra-Textiles/v2/issues/2623)) ([b6a0a2b](https://github.com/Jaal-Yantra-Textiles/v2/commit/b6a0a2b9d0fac4e55571f213976ca3748489178f))
* **dropship:** a maker's shipment no longer books a production run on the seller ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732)) ([#2810](https://github.com/Jaal-Yantra-Textiles/v2/issues/2810)) ([3c8d8cc](https://github.com/Jaal-Yantra-Textiles/v2/commit/3c8d8ccba34a1ee96e13997ee341180b460ba557)), closes [#182](https://github.com/Jaal-Yantra-Textiles/v2/issues/182) [#182](https://github.com/Jaal-Yantra-Textiles/v2/issues/182)
* **partners:** a new partner's store gets the platform currencies ([#2825](https://github.com/Jaal-Yantra-Textiles/v2/issues/2825)) ([b3596de](https://github.com/Jaal-Yantra-Textiles/v2/commit/b3596de5bb996f335beeb855577b8307c73efc7f)), closes [#2062](https://github.com/Jaal-Yantra-Textiles/v2/issues/2062)
* **partners:** a partner can no longer verify or activate itself ([#2725](https://github.com/Jaal-Yantra-Textiles/v2/issues/2725)) ([c190981](https://github.com/Jaal-Yantra-Textiles/v2/commit/c190981a1f9b7cbb3a17e5827f90fbc462c9795d)), closes [#2717](https://github.com/Jaal-Yantra-Textiles/v2/issues/2717)
* **partners:** a payout paid outside the app shows Paid, not Pending ([#2821](https://github.com/Jaal-Yantra-Textiles/v2/issues/2821)) ([acfaaec](https://github.com/Jaal-Yantra-Textiles/v2/commit/acfaaec5f8ac77b1002819a21489116e0b4f8f19))
* **payu:** a PayU payment counts only when PayU's verify_payment says so ([#2574](https://github.com/Jaal-Yantra-Textiles/v2/issues/2574)) ([#2656](https://github.com/Jaal-Yantra-Textiles/v2/issues/2656)) ([e612a5e](https://github.com/Jaal-Yantra-Textiles/v2/commit/e612a5efbfe1693d86674fc4d033bf236a14c047))
* **email:** a pickup-option order shipped abroad gets "delivered", not "handed to you in person" ([#2757](https://github.com/Jaal-Yantra-Textiles/v2/issues/2757)) ([0111886](https://github.com/Jaal-Yantra-Textiles/v2/commit/0111886e9509fd80da61ff3cdd946e8a8b253b13)), closes [#123](https://github.com/Jaal-Yantra-Textiles/v2/issues/123)
* **#2572:** a repeat PayU webhook is not a "second payment" ([#2575](https://github.com/Jaal-Yantra-Textiles/v2/issues/2575)) ([f5493bb](https://github.com/Jaal-Yantra-Textiles/v2/commit/f5493bbabe24d133f0a26d5a34de4dd52e16b63b)), closes [#2572](https://github.com/Jaal-Yantra-Textiles/v2/issues/2572)
* **#2606:** a sample's technique counts only if the partner did that work ([#2607](https://github.com/Jaal-Yantra-Textiles/v2/issues/2607)) ([35d5748](https://github.com/Jaal-Yantra-Textiles/v2/commit/35d57481c1734db8247b19e691cd79abad734d8f)), closes [#2606](https://github.com/Jaal-Yantra-Textiles/v2/issues/2606) [#2606](https://github.com/Jaal-Yantra-Textiles/v2/issues/2606)
* **tasks:** a task made from a template keeps the caller's metadata, dates and status ([#2771](https://github.com/Jaal-Yantra-Textiles/v2/issues/2771)) ([#2772](https://github.com/Jaal-Yantra-Textiles/v2/issues/2772)) ([6fd9bfd](https://github.com/Jaal-Yantra-Textiles/v2/commit/6fd9bfde180d5704333280cabc3d43c759db086f))
* **partner-ui:** a work sample with a photo saves again ([#2824](https://github.com/Jaal-Yantra-Textiles/v2/issues/2824)) ([51edeed](https://github.com/Jaal-Yantra-Textiles/v2/commit/51edeed1619c653973451835d09e46929d084013)), closes [#1545](https://github.com/Jaal-Yantra-Textiles/v2/issues/1545)
* **shipping:** admin fulfilments no longer book a carrier by surprise; DTDC air + auto-pickup for partners ([#2403](https://github.com/Jaal-Yantra-Textiles/v2/issues/2403)) ([#2871](https://github.com/Jaal-Yantra-Textiles/v2/issues/2871)) ([3bad88d](https://github.com/Jaal-Yantra-Textiles/v2/commit/3bad88d5d4f5e8e21b68815dcabb18efd8f842cb)), closes [#189](https://github.com/Jaal-Yantra-Textiles/v2/issues/189) [#189](https://github.com/Jaal-Yantra-Textiles/v2/issues/189) [#189](https://github.com/Jaal-Yantra-Textiles/v2/issues/189)
* **#2292:** admin MCP list tools send q where the route searches, and stop offering it where it does not ([#2299](https://github.com/Jaal-Yantra-Textiles/v2/issues/2299)) ([c6095df](https://github.com/Jaal-Yantra-Textiles/v2/commit/c6095df1c568141fe65a35a875df02d801a01f10)), closes [#2292](https://github.com/Jaal-Yantra-Textiles/v2/issues/2292) [#2292](https://github.com/Jaal-Yantra-Textiles/v2/issues/2292)
* **email:** an unpaid COD order is not "paid" or "to be refunded" ([#175](https://github.com/Jaal-Yantra-Textiles/v2/issues/175)) ([#2644](https://github.com/Jaal-Yantra-Textiles/v2/issues/2644)) ([403fe8d](https://github.com/Jaal-Yantra-Textiles/v2/commit/403fe8d1d7c95dd653ed1413a31014bd46d25799))
* **partners:** authenticate the shipment label + pickup routes ([#2618](https://github.com/Jaal-Yantra-Textiles/v2/issues/2618)) ([#2619](https://github.com/Jaal-Yantra-Textiles/v2/issues/2619)) ([4d17a6f](https://github.com/Jaal-Yantra-Textiles/v2/commit/4d17a6f695916010e908b23b3888a215b24c8819)), closes [#2614](https://github.com/Jaal-Yantra-Textiles/v2/issues/2614)
* **oracle:** auto-deploy retries an unsigned image, rolls back to the real old image, gives migrations 60 s ([#1085](https://github.com/Jaal-Yantra-Textiles/v2/issues/1085)) ([#2641](https://github.com/Jaal-Yantra-Textiles/v2/issues/2641)) ([207a8c4](https://github.com/Jaal-Yantra-Textiles/v2/commit/207a8c423b50b6103a818df41be89b5960daee5f))
* **payments:** balance page charged a stale Stripe amount after an order edit ([#2512](https://github.com/Jaal-Yantra-Textiles/v2/issues/2512)) ([a8dbc0f](https://github.com/Jaal-Yantra-Textiles/v2/commit/a8dbc0f744f668b36abfad7fbaef07e09bd77e09)), closes [#101](https://github.com/Jaal-Yantra-Textiles/v2/issues/101) [#101](https://github.com/Jaal-Yantra-Textiles/v2/issues/101) [#101](https://github.com/Jaal-Yantra-Textiles/v2/issues/101) [#101](https://github.com/Jaal-Yantra-Textiles/v2/issues/101)
* **admin:** blog editor drops pasted colours and fonts ([#2722](https://github.com/Jaal-Yantra-Textiles/v2/issues/2722)) ([#2729](https://github.com/Jaal-Yantra-Textiles/v2/issues/2729)) ([f22f1eb](https://github.com/Jaal-Yantra-Textiles/v2/commit/f22f1eb3b04e26360b59ff7a9a17ef0d970ec223))
* **partner-android:** bottom buttons no longer hide behind the phone's back/home bar ([#2778](https://github.com/Jaal-Yantra-Textiles/v2/issues/2778)) ([bf2efc0](https://github.com/Jaal-Yantra-Textiles/v2/commit/bf2efc0915c330de491f2b6dc51cc1f9fe8dc316))
* **designs:** bought material is pickable for a design; storeless BOM lines sit at the warehouse ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732)) ([#2794](https://github.com/Jaal-Yantra-Textiles/v2/issues/2794)) ([93392f7](https://github.com/Jaal-Yantra-Textiles/v2/commit/93392f72a93feafb7a8c228f3126bf7ebc42a784))
* **feedback:** buyer feedback links work — one answer, partner domain, no partner-feedback exposure ([#2653](https://github.com/Jaal-Yantra-Textiles/v2/issues/2653)) ([7ccd9f1](https://github.com/Jaal-Yantra-Textiles/v2/commit/7ccd9f1eecafe730f3d1159954fd3a6d1c2d8ab2))
* **socials:** campaign retry reuses the item's post — no more duplicate Instagram posts ([#2684](https://github.com/Jaal-Yantra-Textiles/v2/issues/2684)) ([#2685](https://github.com/Jaal-Yantra-Textiles/v2/issues/2685)) ([93ada2a](https://github.com/Jaal-Yantra-Textiles/v2/commit/93ada2a3c6a628b6755bc0215330865dd5e5a268))
* **admin:** cap table ownership donut shows one slice per holder, by shares ([#2513](https://github.com/Jaal-Yantra-Textiles/v2/issues/2513)) ([b2a11d9](https://github.com/Jaal-Yantra-Textiles/v2/commit/b2a11d9474d3d975b8a001933666594efdc77061))
* **shipping:** catch parcel weight/size typed in kg or metres ([#2403](https://github.com/Jaal-Yantra-Textiles/v2/issues/2403)) ([#2870](https://github.com/Jaal-Yantra-Textiles/v2/issues/2870)) ([364f7d1](https://github.com/Jaal-Yantra-Textiles/v2/commit/364f7d1e0b5a9863f5481bad7e02b9c66a513c4d))
* **shipping:** check a parcel before booking, charge Delhivery freight to the partner, honour the partner's pick ([#2868](https://github.com/Jaal-Yantra-Textiles/v2/issues/2868)) ([e9384f3](https://github.com/Jaal-Yantra-Textiles/v2/commit/e9384f3a6cec4b1d3b5f5ccb6828394265a9942b)), closes [#189](https://github.com/Jaal-Yantra-Textiles/v2/issues/189) [#189](https://github.com/Jaal-Yantra-Textiles/v2/issues/189)
* **storefront:** checkout list shows design-order lines and scrolls ([#2594](https://github.com/Jaal-Yantra-Textiles/v2/issues/2594)) ([c49d4e5](https://github.com/Jaal-Yantra-Textiles/v2/commit/c49d4e550c9ea367968662c572c7a11469d96ae8))
* **storefront:** cicilabel had no /feedback page — delivery-email links 404'd ([#2689](https://github.com/Jaal-Yantra-Textiles/v2/issues/2689)) ([262327f](https://github.com/Jaal-Yantra-Textiles/v2/commit/262327fc33e043239720a27300a506dca205882e)), closes [#176](https://github.com/Jaal-Yantra-Textiles/v2/issues/176) [#176](https://github.com/Jaal-Yantra-Textiles/v2/issues/176)
* **producers:** close the Flow A gaps — maker search, team verify, job state, thumbnails, deliveries ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732)) ([#2795](https://github.com/Jaal-Yantra-Textiles/v2/issues/2795)) ([0b06fd1](https://github.com/Jaal-Yantra-Textiles/v2/commit/0b06fd1b9babe7b72e257b328d11b56c8a21b67d))
* **partners:** close the smaller ownership gaps ([#2854](https://github.com/Jaal-Yantra-Textiles/v2/issues/2854)) ([#2855](https://github.com/Jaal-Yantra-Textiles/v2/issues/2855)) ([915f223](https://github.com/Jaal-Yantra-Textiles/v2/commit/915f223f1228cf12b7bae6e22c83d7ae0bfd6bb8))
* **ops:** close-received closes a Processing order its receipts fully cover ([#2507](https://github.com/Jaal-Yantra-Textiles/v2/issues/2507)) ([cd2b886](https://github.com/Jaal-Yantra-Textiles/v2/commit/cd2b8866f68a266d311512b5ced674ade0174cc8))
* **#2532:** compare tax invoices key-order-independently (jsonb reorders keys) ([#2540](https://github.com/Jaal-Yantra-Textiles/v2/issues/2540)) ([45c3a4b](https://github.com/Jaal-Yantra-Textiles/v2/commit/45c3a4b89efa627cfde5f8796875bc0fe2be767b)), closes [#2532](https://github.com/Jaal-Yantra-Textiles/v2/issues/2532) [#2539](https://github.com/Jaal-Yantra-Textiles/v2/issues/2539)
* **fx:** converted prices follow a changed base price; re-rate no longer deletes the base price ([#2828](https://github.com/Jaal-Yantra-Textiles/v2/issues/2828)) ([f6ce776](https://github.com/Jaal-Yantra-Textiles/v2/commit/f6ce7769ce07601d040a08531957b0a5ad945754)), closes [#2826](https://github.com/Jaal-Yantra-Textiles/v2/issues/2826) [#2827](https://github.com/Jaal-Yantra-Textiles/v2/issues/2827) [#2826](https://github.com/Jaal-Yantra-Textiles/v2/issues/2826) [#2827](https://github.com/Jaal-Yantra-Textiles/v2/issues/2827)
* **partner-android:** Create shipment dialog really clears the back/home bar ([#2779](https://github.com/Jaal-Yantra-Textiles/v2/issues/2779)) ([482f446](https://github.com/Jaal-Yantra-Textiles/v2/commit/482f4468f2050ea191ec0298f703f961036c8aca)), closes [#2778](https://github.com/Jaal-Yantra-Textiles/v2/issues/2778)
* **mcp:** create_product advertises images as [{ url }], the shape core accepts ([#2498](https://github.com/Jaal-Yantra-Textiles/v2/issues/2498)) ([a0c0a04](https://github.com/Jaal-Yantra-Textiles/v2/commit/a0c0a046dea9e198461e2d91a293276953561417))
* **mcp:** create_product can pass options and variants ([#1982](https://github.com/Jaal-Yantra-Textiles/v2/issues/1982)) ([#2493](https://github.com/Jaal-Yantra-Textiles/v2/issues/2493)) ([e2ccd2a](https://github.com/Jaal-Yantra-Textiles/v2/commit/e2ccd2a112f9e1dc94bc358211fa486ffd5eabca))
* **oracle:** DATABASE_URL sslmode=disable so migrations can connect ([#1085](https://github.com/Jaal-Yantra-Textiles/v2/issues/1085)) ([#2647](https://github.com/Jaal-Yantra-Textiles/v2/issues/2647)) ([28d3ad4](https://github.com/Jaal-Yantra-Textiles/v2/commit/28d3ad45b848844643b898d3c82ac006facd10b4))
* **shipping:** Delhivery inventory shipments get a label, a pickup and their real contents ([#2614](https://github.com/Jaal-Yantra-Textiles/v2/issues/2614)) ([3a76fb8](https://github.com/Jaal-Yantra-Textiles/v2/commit/3a76fb8f5de0f7daf6dcce58794f94cf30d68e8d))
* **#2543:** design board refreshes once per finished tool, not per streamed chunk ([#2546](https://github.com/Jaal-Yantra-Textiles/v2/issues/2546)) ([0d6f958](https://github.com/Jaal-Yantra-Textiles/v2/commit/0d6f95870df49b5220fc8afac5174d3d946600b9)), closes [#2543](https://github.com/Jaal-Yantra-Textiles/v2/issues/2543) [#2543](https://github.com/Jaal-Yantra-Textiles/v2/issues/2543) [#2543](https://github.com/Jaal-Yantra-Textiles/v2/issues/2543)
* **#2543:** design chat security — design access tokens, conversation tokens, rate limits ([#2544](https://github.com/Jaal-Yantra-Textiles/v2/issues/2544)) ([a034dcb](https://github.com/Jaal-Yantra-Textiles/v2/commit/a034dcb0108e7240a8530a48b53513c961136247)), closes [#2543](https://github.com/Jaal-Yantra-Textiles/v2/issues/2543) [#2543](https://github.com/Jaal-Yantra-Textiles/v2/issues/2543)
* **#2543:** design chat sends its live design id + token; proxy errors decode ([#2545](https://github.com/Jaal-Yantra-Textiles/v2/issues/2545)) ([d8033a3](https://github.com/Jaal-Yantra-Textiles/v2/commit/d8033a34a788b4143f9be90a2c9106debcb14f9b)), closes [#2543](https://github.com/Jaal-Yantra-Textiles/v2/issues/2543) [#2544](https://github.com/Jaal-Yantra-Textiles/v2/issues/2544)
* **#2556:** design chat starts the next piece itself; flags a "saved" claim with nothing saved ([#2559](https://github.com/Jaal-Yantra-Textiles/v2/issues/2559)) ([d72020a](https://github.com/Jaal-Yantra-Textiles/v2/commit/d72020aa25f0d89ea3abc742f08a7d7e1ac56fcd)), closes [#2556](https://github.com/Jaal-Yantra-Textiles/v2/issues/2556)
* **admin:** Designs "Bundles" view crashed — table with no pagination ([#2517](https://github.com/Jaal-Yantra-Textiles/v2/issues/2517)) ([83594f1](https://github.com/Jaal-Yantra-Textiles/v2/commit/83594f1488f2220dbe0a85395a01243439dbb32d))
* **tracking:** DTDC 'Not Picked' / 'Pickup Awaited' is not a pickup ([#2836](https://github.com/Jaal-Yantra-Textiles/v2/issues/2836)) ([14903d2](https://github.com/Jaal-Yantra-Textiles/v2/commit/14903d24e5ba495f6f4fc345fa752fd9d94fe9d8)), closes [#182](https://github.com/Jaal-Yantra-Textiles/v2/issues/182)
* **shipments:** DTDC tracking link 404s; cancelled AWB stays in the order mirror ([#2701](https://github.com/Jaal-Yantra-Textiles/v2/issues/2701)) ([1e570d1](https://github.com/Jaal-Yantra-Textiles/v2/commit/1e570d1fc696769d0c8212b06c9dac2043ee1ca7))
* **dropship:** Flow B works end to end ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732)) ([#2796](https://github.com/Jaal-Yantra-Textiles/v2/issues/2796)) ([9e04018](https://github.com/Jaal-Yantra-Textiles/v2/commit/9e0401849eda6c286ce178f2f4ff72eef3a199f9))
* **admin:** folder "Extract Features" showed no progress bar until a reload ([#2690](https://github.com/Jaal-Yantra-Textiles/v2/issues/2690)) ([2cff5a1](https://github.com/Jaal-Yantra-Textiles/v2/commit/2cff5a19d40b127a26a18c0c9f5ba2f3a4d944dc))
* **#2587:** folder photo opens in the gallery with its textile analysis; HEIC photos load ([#2588](https://github.com/Jaal-Yantra-Textiles/v2/issues/2588)) ([a59c927](https://github.com/Jaal-Yantra-Textiles/v2/commit/a59c92775719dff5fd6e28232c63861d1cd8afd3)), closes [#2587](https://github.com/Jaal-Yantra-Textiles/v2/issues/2587) [#2587](https://github.com/Jaal-Yantra-Textiles/v2/issues/2587) [#2587](https://github.com/Jaal-Yantra-Textiles/v2/issues/2587)
* **storefront:** force-relink deps on Vercel so a stale build cache can't break the build ([#2615](https://github.com/Jaal-Yantra-Textiles/v2/issues/2615)) ([bf5afd8](https://github.com/Jaal-Yantra-Textiles/v2/commit/bf5afd8b05e7cff22268f59d792acc6fee1d9f95))
* **inventory-orders:** give every carrier rebooking its own reference ([#2860](https://github.com/Jaal-Yantra-Textiles/v2/issues/2860)) ([c52a89d](https://github.com/Jaal-Yantra-Textiles/v2/commit/c52a89d4b288201e50670984232cdfd8f2160d57))
* **ai:** give every PgVector a name — knowledge search failed "id must be provided" ([#2783](https://github.com/Jaal-Yantra-Textiles/v2/issues/2783)) ([a066340](https://github.com/Jaal-Yantra-Textiles/v2/commit/a066340431baf04e8365b148e97f424d522540d0)), closes [#2781](https://github.com/Jaal-Yantra-Textiles/v2/issues/2781)
* **partner:** give the accepts_partner_work migration a unique name ([#2759](https://github.com/Jaal-Yantra-Textiles/v2/issues/2759)) ([ca0c5f4](https://github.com/Jaal-Yantra-Textiles/v2/commit/ca0c5f4a1abf1586e582a64fd79178a645d5655f)), closes [#2754](https://github.com/Jaal-Yantra-Textiles/v2/issues/2754) [#2750](https://github.com/Jaal-Yantra-Textiles/v2/issues/2750)
* **shipments:** hide "Book pickup" where the carrier can't book one ([#2700](https://github.com/Jaal-Yantra-Textiles/v2/issues/2700)) ([ccc5302](https://github.com/Jaal-Yantra-Textiles/v2/commit/ccc5302096fc56afb94608b49443a3244bba4777)), closes [#2698](https://github.com/Jaal-Yantra-Textiles/v2/issues/2698) [#2699](https://github.com/Jaal-Yantra-Textiles/v2/issues/2699)
* **partners:** inventory order detail sends raw_materials as a list — Android could not open orders ([#2777](https://github.com/Jaal-Yantra-Textiles/v2/issues/2777)) ([0b97459](https://github.com/Jaal-Yantra-Textiles/v2/commit/0b97459c39dd0ccf25be3e8af775f861466ffa12))
* **partners:** inventory orders list newest first ([#2671](https://github.com/Jaal-Yantra-Textiles/v2/issues/2671)) ([9e5c4a5](https://github.com/Jaal-Yantra-Textiles/v2/commit/9e5c4a5429b377d6f6563e86fc50b94de5e1d3eb))
* **#2543:** keep the sign-in code out of the email log ([#2548](https://github.com/Jaal-Yantra-Textiles/v2/issues/2548)) ([4ee8a19](https://github.com/Jaal-Yantra-Textiles/v2/commit/4ee8a19f0766d986f6b50c1af27e5164119133ed)), closes [#2543](https://github.com/Jaal-Yantra-Textiles/v2/issues/2543) [#2543](https://github.com/Jaal-Yantra-Textiles/v2/issues/2543) [#2547](https://github.com/Jaal-Yantra-Textiles/v2/issues/2547) [#2543](https://github.com/Jaal-Yantra-Textiles/v2/issues/2543)
* **payouts:** maker pay follows edits; paid-outside counts; store fee off the seller's share; late refunds recovered ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732)) ([#2803](https://github.com/Jaal-Yantra-Textiles/v2/issues/2803)) ([81538b5](https://github.com/Jaal-Yantra-Textiles/v2/commit/81538b5078a5da6e52847c236418ea54cb4c93f4)), closes [#182](https://github.com/Jaal-Yantra-Textiles/v2/issues/182)
* **partners:** missing admin name is a 400 that says what to send, not a bare 500 ([#2604](https://github.com/Jaal-Yantra-Textiles/v2/issues/2604)) ([1b3ffd5](https://github.com/Jaal-Yantra-Textiles/v2/commit/1b3ffd59672fdbda781f2d265fb03569ab4ade3f))
* **products:** no product is born without a shipping profile ([#1982](https://github.com/Jaal-Yantra-Textiles/v2/issues/1982)) ([#2492](https://github.com/Jaal-Yantra-Textiles/v2/issues/2492)) ([db66122](https://github.com/Jaal-Yantra-Textiles/v2/commit/db6612252d4d85564951b084537caad312eafbe8)), closes [#1983](https://github.com/Jaal-Yantra-Textiles/v2/issues/1983)
* **admin graph:** nodes that opened nothing now open their record ([#2812](https://github.com/Jaal-Yantra-Textiles/v2/issues/2812)) ([7455f2a](https://github.com/Jaal-Yantra-Textiles/v2/commit/7455f2a753bfa48597324d3aa8f99f6a4b91d04c))
* **shipping:** offer DTDC in the admin and partner carrier pickers ([#2748](https://github.com/Jaal-Yantra-Textiles/v2/issues/2748)) ([c1d8555](https://github.com/Jaal-Yantra-Textiles/v2/commit/c1d85558ee1ba2ebc7436970dc0cf410056648a9)), closes [#2747](https://github.com/Jaal-Yantra-Textiles/v2/issues/2747)
* **partner-ui:** one-line shipping method with an info tooltip; "Continue" no longer marks a parcel shipped ([#2869](https://github.com/Jaal-Yantra-Textiles/v2/issues/2869)) ([34c41b3](https://github.com/Jaal-Yantra-Textiles/v2/commit/34c41b382507ee0e65f77fc21b79c1d18d7a1bc9))
* **production-runs:** order-linked runs can be approved again ([#2646](https://github.com/Jaal-Yantra-Textiles/v2/issues/2646)) ([#2648](https://github.com/Jaal-Yantra-Textiles/v2/issues/2648)) ([6fddd8e](https://github.com/Jaal-Yantra-Textiles/v2/commit/6fddd8e50f26acbd366358261a7baa2f1ffafcbb)), closes [#1123](https://github.com/Jaal-Yantra-Textiles/v2/issues/1123) [#178](https://github.com/Jaal-Yantra-Textiles/v2/issues/178) [#1123](https://github.com/Jaal-Yantra-Textiles/v2/issues/1123)
* **invoice:** paid is net of refunds, credits get their own row ([#2849](https://github.com/Jaal-Yantra-Textiles/v2/issues/2849)) ([1e24b7c](https://github.com/Jaal-Yantra-Textiles/v2/commit/1e24b7c1d075c4a4113a327695f31daf45e0f3fd)), closes [#176](https://github.com/Jaal-Yantra-Textiles/v2/issues/176)
* **design-graph:** palette node lists its colours and sizes, and edits both ([#2621](https://github.com/Jaal-Yantra-Textiles/v2/issues/2621)) ([0b2e93a](https://github.com/Jaal-Yantra-Textiles/v2/commit/0b2e93a86b3e1bbe91ab9a8d5fe0ff841908592d))
* **designs:** partner filter returns every linked design; list state lives in the URL ([#2620](https://github.com/Jaal-Yantra-Textiles/v2/issues/2620)) ([6fb0b21](https://github.com/Jaal-Yantra-Textiles/v2/commit/6fb0b2185acc1f90e8aefa2cd393007642db9659))
* **partners:** partners can only touch their own records (ownership audit) ([#2853](https://github.com/Jaal-Yantra-Textiles/v2/issues/2853)) ([dba6fba](https://github.com/Jaal-Yantra-Textiles/v2/commit/dba6fba18e15f96a09524a48c31535d4ab967adf))
* **flows:** payout WhatsApp flow never ran: subscribe payment_submission.* events ([#2703](https://github.com/Jaal-Yantra-Textiles/v2/issues/2703)) ([3272057](https://github.com/Jaal-Yantra-Textiles/v2/commit/32720571579f63ae84a4754f3d0a44c202a4b057))
* **#2580:** PayU postservice answers JSON; a cancel that leaves money unrefunded says so ([#2586](https://github.com/Jaal-Yantra-Textiles/v2/issues/2586)) ([7861887](https://github.com/Jaal-Yantra-Textiles/v2/commit/7861887769cbf228e5024a75b9ddf6789f9811fd)), closes [#2580](https://github.com/Jaal-Yantra-Textiles/v2/issues/2580) [#158](https://github.com/Jaal-Yantra-Textiles/v2/issues/158) [#2581](https://github.com/Jaal-Yantra-Textiles/v2/issues/2581)
* **admin:** Pending work drawers scroll; Balances box says due once goods ship ([#2782](https://github.com/Jaal-Yantra-Textiles/v2/issues/2782)) ([05800bd](https://github.com/Jaal-Yantra-Textiles/v2/commit/05800bd1a6c488858aeb58cb0aed9a2aa176131f))
* **partner-android:** Play Console warnings — outdated fragment, edge-to-edge insets ([#2522](https://github.com/Jaal-Yantra-Textiles/v2/issues/2522)) ([d8e59ff](https://github.com/Jaal-Yantra-Textiles/v2/commit/d8e59ff3756a3c9a8e7240fbe411f2f89b7927e3))
* **docs:** publish only checked user guides on docs.jaalyantra.com ([#2722](https://github.com/Jaal-Yantra-Textiles/v2/issues/2722)) ([#2723](https://github.com/Jaal-Yantra-Textiles/v2/issues/2723)) ([21a93d0](https://github.com/Jaal-Yantra-Textiles/v2/commit/21a93d0ed788e26bb3bdb27dcec5f53bcd0b5a3a))
* **payments:** re-align a deposit before every payment session ([#176](https://github.com/Jaal-Yantra-Textiles/v2/issues/176) charged in full) ([#2643](https://github.com/Jaal-Yantra-Textiles/v2/issues/2643)) ([d86c466](https://github.com/Jaal-Yantra-Textiles/v2/commit/d86c46697d0d0219052d0c6359bc7ac04ba2a44d))
* **shipping:** read Delhivery tracking pushes; poll Delhivery supplier shipments ([#2525](https://github.com/Jaal-Yantra-Textiles/v2/issues/2525)) ([8313394](https://github.com/Jaal-Yantra-Textiles/v2/commit/8313394c8e4733fb2d24485798fb69043d7d8e5b))
* **socials:** resize our photos before Facebook fetches them — over 10 MB failed the whole album ([#2683](https://github.com/Jaal-Yantra-Textiles/v2/issues/2683)) ([52bfa4c](https://github.com/Jaal-Yantra-Textiles/v2/commit/52bfa4c508a4a4df7914a9dd342a4e8072234329))
* **storefront:** robots.txt turns away AI and Meta search crawlers ([#2761](https://github.com/Jaal-Yantra-Textiles/v2/issues/2761)) ([419fcbc](https://github.com/Jaal-Yantra-Textiles/v2/commit/419fcbc9b1ee591c57bd6e38e5e16a2607133b48))
* **textile-extraction:** save results by default — an unsaved run keeps nothing ([#2624](https://github.com/Jaal-Yantra-Textiles/v2/issues/2624)) ([0976b75](https://github.com/Jaal-Yantra-Textiles/v2/commit/0976b7533a81cc959dfde012b0d58147b51b3694))
* **products:** saving a maker story a second time no longer fails with "Cannot create multiple links" ([#2751](https://github.com/Jaal-Yantra-Textiles/v2/issues/2751)) ([b71b085](https://github.com/Jaal-Yantra-Textiles/v2/commit/b71b0859fcd85e7201b483fdd6af51906ce9e196)), closes [#859](https://github.com/Jaal-Yantra-Textiles/v2/issues/859)
* **payments:** seal partners' own PayU salt — at rest and in the buyer's browser ([#2726](https://github.com/Jaal-Yantra-Textiles/v2/issues/2726)) ([26ca363](https://github.com/Jaal-Yantra-Textiles/v2/commit/26ca36399557142b6e556b1c1f628627d4055d51)), closes [#2717](https://github.com/Jaal-Yantra-Textiles/v2/issues/2717)
* **e2e:** seed fixtures follow the [#2505](https://github.com/Jaal-Yantra-Textiles/v2/issues/2505) bundle size rule ([#2510](https://github.com/Jaal-Yantra-Textiles/v2/issues/2510)) ([4427427](https://github.com/Jaal-Yantra-Textiles/v2/commit/44274272e73bb0f1542ca0509403cef26d5b7832)), closes [#2264](https://github.com/Jaal-Yantra-Textiles/v2/issues/2264) [#2264](https://github.com/Jaal-Yantra-Textiles/v2/issues/2264) [#2357](https://github.com/Jaal-Yantra-Textiles/v2/issues/2357)
* **plans:** seeded partner plans match the seller terms ([#2833](https://github.com/Jaal-Yantra-Textiles/v2/issues/2833)) ([856d3d5](https://github.com/Jaal-Yantra-Textiles/v2/commit/856d3d54ed49b765164951871144ab79d4c7e7fa))
* **faire:** send alpha-3 geo codes and drop currencies Faire doesn't sell in ([#2551](https://github.com/Jaal-Yantra-Textiles/v2/issues/2551)) ([f27ebfb](https://github.com/Jaal-Yantra-Textiles/v2/commit/f27ebfbf76f1dcaa93ba392dd4dec02571dc8fc4))
* **ai:** SEO and inventory image extraction try the next free model instead of failing ([#2788](https://github.com/Jaal-Yantra-Textiles/v2/issues/2788)) ([cdb7fb9](https://github.com/Jaal-Yantra-Textiles/v2/commit/cdb7fb9cd7cb0373a1f6174ca8b5f02f4e0897cd))
* **#2583:** settle overstated payment collections on fully paid orders ([#2584](https://github.com/Jaal-Yantra-Textiles/v2/issues/2584)) ([254e496](https://github.com/Jaal-Yantra-Textiles/v2/commit/254e496d661df102b10a149eec073841af3153b7)), closes [#2583](https://github.com/Jaal-Yantra-Textiles/v2/issues/2583) [#2583](https://github.com/Jaal-Yantra-Textiles/v2/issues/2583) [#101](https://github.com/Jaal-Yantra-Textiles/v2/issues/101)
* **faire:** ship plugin 0.2.15 — commit package.json with the refloat and dispatch the deploy ([#2553](https://github.com/Jaal-Yantra-Textiles/v2/issues/2553)) ([04ae56c](https://github.com/Jaal-Yantra-Textiles/v2/commit/04ae56c3d1d9a42685aacec9868def4aa739ba1b))
* **partners:** shipment-carriers 401 signed partners out; guard every partner route's auth matcher ([#2710](https://github.com/Jaal-Yantra-Textiles/v2/issues/2710)) ([cb1111c](https://github.com/Jaal-Yantra-Textiles/v2/commit/cb1111ced25e2a8f8d43a969e0e71b1060fb4219)), closes [#2694](https://github.com/Jaal-Yantra-Textiles/v2/issues/2694) [#2618](https://github.com/Jaal-Yantra-Textiles/v2/issues/2618)
* **storefront:** shop addresses are valid DNS labels; re-attach a bad one ([#2848](https://github.com/Jaal-Yantra-Textiles/v2/issues/2848)) ([0cbb947](https://github.com/Jaal-Yantra-Textiles/v2/commit/0cbb947e73430d26401894fe9a04ae0f3b1cb2a8))
* **email:** shop links go to the shop; jaalyantra.com is the business, not the store ([#2650](https://github.com/Jaal-Yantra-Textiles/v2/issues/2650)) ([be604bb](https://github.com/Jaal-Yantra-Textiles/v2/commit/be604bb2346fa97f5a7684d68b1ab613e6b667c6))
* **partner-android:** sign-out stops pushes, run media goes straight to storage, sign-in spinner ([#2675](https://github.com/Jaal-Yantra-Textiles/v2/issues/2675)) ([37fcca1](https://github.com/Jaal-Yantra-Textiles/v2/commit/37fcca1193215a2e6a258c54f1a0b5670b986b25))
* **faire:** skip the stock push right after a create; products/brand routes use the account's auth mode ([#2554](https://github.com/Jaal-Yantra-Textiles/v2/issues/2554)) ([4bb966a](https://github.com/Jaal-Yantra-Textiles/v2/commit/4bb966ae150a41fcc8212e276f0dbcb70f98469b))
* **security:** social-platforms API stops returning cached page tokens ([#2730](https://github.com/Jaal-Yantra-Textiles/v2/issues/2730)) ([efa5408](https://github.com/Jaal-Yantra-Textiles/v2/commit/efa540801e7d913b4149ca2600dd5c607a5a3707))
* **partners:** spec saves with loaded rows, keep buyer options, no cart mail after purchase, credit-people path ([#2807](https://github.com/Jaal-Yantra-Textiles/v2/issues/2807)) ([796187f](https://github.com/Jaal-Yantra-Textiles/v2/commit/796187f04613dfdec82118e8c4f6995bc0a33297)), closes [#182](https://github.com/Jaal-Yantra-Textiles/v2/issues/182)
* **security:** store Facebook page tokens encrypted, not in plaintext ([#2682](https://github.com/Jaal-Yantra-Textiles/v2/issues/2682)) ([#2819](https://github.com/Jaal-Yantra-Textiles/v2/issues/2819)) ([6ee5be8](https://github.com/Jaal-Yantra-Textiles/v2/commit/6ee5be83148590a8c629d878ddafb6e1fd10c925)), closes [#2730](https://github.com/Jaal-Yantra-Textiles/v2/issues/2730)
* **admin:** supplier names in buying-request picker, en-IN rupees, manual AWB form ([#2858](https://github.com/Jaal-Yantra-Textiles/v2/issues/2858)) ([#2859](https://github.com/Jaal-Yantra-Textiles/v2/issues/2859)) ([c2ca953](https://github.com/Jaal-Yantra-Textiles/v2/commit/c2ca953802c09b52033db293de5a7b7bd21c681c))
* **#2532:** tax invoice PDF — a long detail value drops below its label ([#2537](https://github.com/Jaal-Yantra-Textiles/v2/issues/2537)) ([2b70e41](https://github.com/Jaal-Yantra-Textiles/v2/commit/2b70e418ecd40019e27f4c7983ea7052aa6ccfdd)), closes [#2532](https://github.com/Jaal-Yantra-Textiles/v2/issues/2532)
* **#2532:** tax invoices take the seller's state from the GSTIN, print its registered address ([#2536](https://github.com/Jaal-Yantra-Textiles/v2/issues/2536)) ([2031376](https://github.com/Jaal-Yantra-Textiles/v2/commit/2031376d8aa6cafc1b4086ea63ff74d9ff4a32c3)), closes [#2532](https://github.com/Jaal-Yantra-Textiles/v2/issues/2532)
* **#2596:** technique aliases + rate-backed partners in material search ([#2605](https://github.com/Jaal-Yantra-Textiles/v2/issues/2605)) ([e6bf6af](https://github.com/Jaal-Yantra-Textiles/v2/commit/e6bf6af29349dc061629e6ae9b0bbc5a245c2efc)), closes [#2596](https://github.com/Jaal-Yantra-Textiles/v2/issues/2596) [#2596](https://github.com/Jaal-Yantra-Textiles/v2/issues/2596) [#2596](https://github.com/Jaal-Yantra-Textiles/v2/issues/2596)
* **partner apps:** terms accept sends accepted:true ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732)) ([#2843](https://github.com/Jaal-Yantra-Textiles/v2/issues/2843)) ([b98804f](https://github.com/Jaal-Yantra-Textiles/v2/commit/b98804f1f19963a11f1d74c2e609f1d1c373aecf)), closes [#2842](https://github.com/Jaal-Yantra-Textiles/v2/issues/2842)
* **deposits:** the first PayU link and email are for the deposit; harden deposit re-base ([#2645](https://github.com/Jaal-Yantra-Textiles/v2/issues/2645)) ([#2654](https://github.com/Jaal-Yantra-Textiles/v2/issues/2654)) ([9a85942](https://github.com/Jaal-Yantra-Textiles/v2/commit/9a8594263c63363094cae0ce0132676ec285c21b)), closes [#176](https://github.com/Jaal-Yantra-Textiles/v2/issues/176) [#2566](https://github.com/Jaal-Yantra-Textiles/v2/issues/2566)
* **email:** the partner's new-order email links the order in the partner portal ([#2744](https://github.com/Jaal-Yantra-Textiles/v2/issues/2744)) ([f356641](https://github.com/Jaal-Yantra-Textiles/v2/commit/f356641f530836bf54c05d3e608f6048b006c894)), closes [#182](https://github.com/Jaal-Yantra-Textiles/v2/issues/182)
* **producer:** the producer can open their own estimate job + docs from the browser run ([#2753](https://github.com/Jaal-Yantra-Textiles/v2/issues/2753)) ([#2768](https://github.com/Jaal-Yantra-Textiles/v2/issues/2768)) ([bb9de52](https://github.com/Jaal-Yantra-Textiles/v2/commit/bb9de529e433fc744dff5100f5eb46bedc884327))
* **producer:** the producer's estimate job is tracking only — the maker makes it ([#2767](https://github.com/Jaal-Yantra-Textiles/v2/issues/2767)) ([#2790](https://github.com/Jaal-Yantra-Textiles/v2/issues/2790)) ([4aa463f](https://github.com/Jaal-Yantra-Textiles/v2/commit/4aa463f755270988cc852ae0cdba186c7106fbe2))
* **#1982:** the shipping-profile hook never blocks a product create ([#2502](https://github.com/Jaal-Yantra-Textiles/v2/issues/2502)) ([069fa62](https://github.com/Jaal-Yantra-Textiles/v2/commit/069fa62006f108cf7caf27d90db81178617ec65b)), closes [#1982](https://github.com/Jaal-Yantra-Textiles/v2/issues/1982) [#2492](https://github.com/Jaal-Yantra-Textiles/v2/issues/2492) [#2499](https://github.com/Jaal-Yantra-Textiles/v2/issues/2499) [pre-#1982](https://github.com/pre-/issues/1982)
* **fees:** the store-fee ledger follows the payout — 15% on the seller's cut for drop-ship lines ([#2830](https://github.com/Jaal-Yantra-Textiles/v2/issues/2830)) ([c0da7bc](https://github.com/Jaal-Yantra-Textiles/v2/commit/c0da7bcfa7aa66acdcf19cbe334e874799d549c9)), closes [#2803](https://github.com/Jaal-Yantra-Textiles/v2/issues/2803)
* **invoices:** treat order credit lines as a pre-tax discount; mismatch is a 400, not a 500 ([#2555](https://github.com/Jaal-Yantra-Textiles/v2/issues/2555)) ([d7f2b6f](https://github.com/Jaal-Yantra-Textiles/v2/commit/d7f2b6f963e0df3c624499b7c8eb5286cf1d4bd3)), closes [#123](https://github.com/Jaal-Yantra-Textiles/v2/issues/123) [#123](https://github.com/Jaal-Yantra-Textiles/v2/issues/123)
* **partner-android:** upload order photos one at a time, shrunk, never twice ([#2659](https://github.com/Jaal-Yantra-Textiles/v2/issues/2659)) ([#2673](https://github.com/Jaal-Yantra-Textiles/v2/issues/2673)) ([d7988ff](https://github.com/Jaal-Yantra-Textiles/v2/commit/d7988ffd6a1da8916c9d23935779eee5d76dd8e3))
* **partner-ios:** upload order photos one at a time, shrunk, never twice ([#2659](https://github.com/Jaal-Yantra-Textiles/v2/issues/2659)) ([#2674](https://github.com/Jaal-Yantra-Textiles/v2/issues/2674)) ([35fb1ad](https://github.com/Jaal-Yantra-Textiles/v2/commit/35fb1adeeda58f736a8db473bd9e23deac104d37))


### Features

* **admin briefs:** 'Add a workshop' on each step of a brief ([#2608](https://github.com/Jaal-Yantra-Textiles/v2/issues/2608)) ([#2814](https://github.com/Jaal-Yantra-Textiles/v2/issues/2814)) ([7579a2d](https://github.com/Jaal-Yantra-Textiles/v2/commit/7579a2de6b25f4eaad0c32938497bc7dbb4fddb2)), closes [#2813](https://github.com/Jaal-Yantra-Textiles/v2/issues/2813)
* **partner-ui:** "Buy handwoven material" sits beside Stock ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732)) ([#2738](https://github.com/Jaal-Yantra-Textiles/v2/issues/2738)) ([e9aed93](https://github.com/Jaal-Yantra-Textiles/v2/commit/e9aed93b87be5ad1cfb4b8b08a5be38bfb8a75c4))
* **storefront:** "listing in progress" for products without photos ([#2501](https://github.com/Jaal-Yantra-Textiles/v2/issues/2501)) ([e812854](https://github.com/Jaal-Yantra-Textiles/v2/commit/e8128545c144778d3068e83d16801651183ed2d0))
* **admin:** "Material on loan" section and lend drawer on the run page ([#2720](https://github.com/Jaal-Yantra-Textiles/v2/issues/2720)) ([7f90a0e](https://github.com/Jaal-Yantra-Textiles/v2/commit/7f90a0ebbe4a46a276be74e29fe09533dd948449)), closes [#2719](https://github.com/Jaal-Yantra-Textiles/v2/issues/2719)
* **#2500:** a design's colours can be parts of one piece — completion asks by size only ([#2509](https://github.com/Jaal-Yantra-Textiles/v2/issues/2509)) ([f451597](https://github.com/Jaal-Yantra-Textiles/v2/commit/f45159765b8657e7954fe05a3404f89c5b836a97)), closes [#2500](https://github.com/Jaal-Yantra-Textiles/v2/issues/2500)
* **storefront:** a needle and thread through "The making"; a rough hand-woven footer ([#2680](https://github.com/Jaal-Yantra-Textiles/v2/issues/2680)) ([f402e5d](https://github.com/Jaal-Yantra-Textiles/v2/commit/f402e5d689e34808990cf3a9c620319e805fe3ae))
* **partners:** a producer finds a maker by technique and chooses them instead of typing an id ([#2753](https://github.com/Jaal-Yantra-Textiles/v2/issues/2753) S2b) ([#2755](https://github.com/Jaal-Yantra-Textiles/v2/issues/2755)) ([02e9f8b](https://github.com/Jaal-Yantra-Textiles/v2/commit/02e9f8b7285e7834c5014928732df2dced8d376d))
* **partners:** a producer's failed purchase is re-bought from another supplier, then the money comes back ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732) S1c-b) ([#2740](https://github.com/Jaal-Yantra-Textiles/v2/issues/2740)) ([6c519e6](https://github.com/Jaal-Yantra-Textiles/v2/commit/6c519e6f6445463b9c54aa25bca947e7756b6ad6))
* **dropship:** a product can ship from the maker's workshop ([#2745](https://github.com/Jaal-Yantra-Textiles/v2/issues/2745)) ([#2746](https://github.com/Jaal-Yantra-Textiles/v2/issues/2746)) ([61eed85](https://github.com/Jaal-Yantra-Textiles/v2/commit/61eed8534b7e95f4da1f0b89b98ca9b1599777df))
* **socials:** a taken-down campaign post reads "removed" on both sides ([#2731](https://github.com/Jaal-Yantra-Textiles/v2/issues/2731)) ([d1c0c0a](https://github.com/Jaal-Yantra-Textiles/v2/commit/d1c0c0a74132fee99983d6d9290863b83ace167b))
* **producer:** accept a maker's estimate + deposit before the job goes out ([#2753](https://github.com/Jaal-Yantra-Textiles/v2/issues/2753) S2d/S2e) ([#2764](https://github.com/Jaal-Yantra-Textiles/v2/issues/2764)) ([cf15843](https://github.com/Jaal-Yantra-Textiles/v2/commit/cf15843bdefb2fe591bf6b62402e7263c23c3d3e))
* **signup:** accept the seller and maker terms at sign-up, as step 2 of the form ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732)) ([#2804](https://github.com/Jaal-Yantra-Textiles/v2/issues/2804)) ([0187cbc](https://github.com/Jaal-Yantra-Textiles/v2/commit/0187cbcf2baec331c6610109ab9e1e233784ba50))
* **briefs:** add a partner to a live brief + brief MCP tools ([#2608](https://github.com/Jaal-Yantra-Textiles/v2/issues/2608)) ([#2813](https://github.com/Jaal-Yantra-Textiles/v2/issues/2813)) ([4bc0939](https://github.com/Jaal-Yantra-Textiles/v2/commit/4bc09390681759d71f0c51424dc6e4563d2954f5))
* **design-orders:** add shop products when amending, pick them in the wizard; a sold design no longer locks a product order ([#2595](https://github.com/Jaal-Yantra-Textiles/v2/issues/2595) S2) ([#2823](https://github.com/Jaal-Yantra-Textiles/v2/issues/2823)) ([47076e0](https://github.com/Jaal-Yantra-Textiles/v2/commit/47076e0ec7307b64660eead25ce5fb97478c7b77)), closes [#123](https://github.com/Jaal-Yantra-Textiles/v2/issues/123)
* **forms:** admin can hide spam form responses and bring them back ([#2792](https://github.com/Jaal-Yantra-Textiles/v2/issues/2792)) ([43569cc](https://github.com/Jaal-Yantra-Textiles/v2/commit/43569ccc28a5c0f554ee135a87dd4c05a0e012b0))
* **partners:** admin QC screen for producer purchases; failed goods leave producer stock; Pay asks PayU first; two money holes closed ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732) S1c) ([#2741](https://github.com/Jaal-Yantra-Textiles/v2/issues/2741)) ([108c7ef](https://github.com/Jaal-Yantra-Textiles/v2/commit/108c7efea9409842167a3ea9d186645ec92eacd1))
* **orders:** after a sample is delivered, email the buyer how to produce with us ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732)) ([#2863](https://github.com/Jaal-Yantra-Textiles/v2/issues/2863)) ([03f5370](https://github.com/Jaal-Yantra-Textiles/v2/commit/03f5370b0d5cdf8cabd2435554d32ef73dbfa733))
* **#2562:** amend an unpaid design order — add or remove designs before checkout ([#2563](https://github.com/Jaal-Yantra-Textiles/v2/issues/2563)) ([3594b17](https://github.com/Jaal-Yantra-Textiles/v2/commit/3594b170970f86cb7da412b04d18a4a0609d2d17)), closes [#2562](https://github.com/Jaal-Yantra-Textiles/v2/issues/2562)
* **#2566:** amend and reprice a design order while its percentage deposit is unpaid ([#2567](https://github.com/Jaal-Yantra-Textiles/v2/issues/2567)) ([f1340f5](https://github.com/Jaal-Yantra-Textiles/v2/commit/f1340f5cfa312c80581d0b96e39f942755702e95)), closes [#2566](https://github.com/Jaal-Yantra-Textiles/v2/issues/2566)
* **partner-ios:** App Store screenshots from demo fixtures ([#2805](https://github.com/Jaal-Yantra-Textiles/v2/issues/2805)) ([cf521b8](https://github.com/Jaal-Yantra-Textiles/v2/commit/cf521b882c58e2631aadfa37f6eee368ce76203d))
* **orders:** apply a credit for money paid outside the system, lower the schedule balance, email the buyer ([#176](https://github.com/Jaal-Yantra-Textiles/v2/issues/176)) ([#2714](https://github.com/Jaal-Yantra-Textiles/v2/issues/2714)) ([ad4d1ff](https://github.com/Jaal-Yantra-Textiles/v2/commit/ad4d1ffeca66c04edb778de10a96630ae2c8ef42))
* **briefs:** attach a partner's rate to a brief choice; brief admin on Medusa patterns ([#2608](https://github.com/Jaal-Yantra-Textiles/v2/issues/2608)) ([#2617](https://github.com/Jaal-Yantra-Textiles/v2/issues/2617)) ([0e335c9](https://github.com/Jaal-Yantra-Textiles/v2/commit/0e335c9c32d89f64462e9346046d2a1e4ba96ec4))
* **payments:** balance links open on the shop (cicilabel.com), not v3 ([#2847](https://github.com/Jaal-Yantra-Textiles/v2/issues/2847)) ([3eeebf7](https://github.com/Jaal-Yantra-Textiles/v2/commit/3eeebf73bdd1826098b7139da770f5b87e1ec94d))
* **payments:** Bitcoin checkout via BTCPay Server (main store + partner stores) ([#2686](https://github.com/Jaal-Yantra-Textiles/v2/issues/2686)) ([6e53c2e](https://github.com/Jaal-Yantra-Textiles/v2/commit/6e53c2e4d960e0e76e8198ae60cf79f347c3553f)), closes [#2656](https://github.com/Jaal-Yantra-Textiles/v2/issues/2656) [#329](https://github.com/Jaal-Yantra-Textiles/v2/issues/329) [#331](https://github.com/Jaal-Yantra-Textiles/v2/issues/331) [#331](https://github.com/Jaal-Yantra-Textiles/v2/issues/331)
* **deploy:** blue/green prod deploy on the A1 box - a new image serves only once healthy ([#2756](https://github.com/Jaal-Yantra-Textiles/v2/issues/2756)) ([f42c59d](https://github.com/Jaal-Yantra-Textiles/v2/commit/f42c59deab829e5bcdb7037467a8ea668df6f94f))
* **producer:** buy material from a photo catalogue; add your delivery address yourself ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732)) ([#2793](https://github.com/Jaal-Yantra-Textiles/v2/issues/2793)) ([fddbe9f](https://github.com/Jaal-Yantra-Textiles/v2/commit/fddbe9f44f79563f7a06db7b67174ca308bcbe10)), closes [#2061](https://github.com/Jaal-Yantra-Textiles/v2/issues/2061)
* **orders:** buyer can keep what's made and cancel the rest; admin stops the remaining balance ([#149](https://github.com/Jaal-Yantra-Textiles/v2/issues/149)) ([#2786](https://github.com/Jaal-Yantra-Textiles/v2/issues/2786)) ([7f41a84](https://github.com/Jaal-Yantra-Textiles/v2/commit/7f41a847b8d942523429120f5739251c90830d73))
* **#2732:** buyer safeguards, onboarded-by-JYT flag, order source; terms email skips suppressed ([#2845](https://github.com/Jaal-Yantra-Textiles/v2/issues/2845)) ([2381e8a](https://github.com/Jaal-Yantra-Textiles/v2/commit/2381e8a2adb9b20872f1cd934878c07306df2b6a)), closes [#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732) [#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732) [#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732)
* **admin:** buyer safeguards, order source and onboarded-by-JYT screens ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732)) ([#2861](https://github.com/Jaal-Yantra-Textiles/v2/issues/2861)) ([941b3ad](https://github.com/Jaal-Yantra-Textiles/v2/commit/941b3add14957c6a8004d4fac1ec0440e624cb5d)), closes [#2845](https://github.com/Jaal-Yantra-Textiles/v2/issues/2845)
* **inventory-transfers:** cancel a loan or a drafted return + guide 'Lending material to a run' ([#2721](https://github.com/Jaal-Yantra-Textiles/v2/issues/2721)) ([d8d0907](https://github.com/Jaal-Yantra-Textiles/v2/commit/d8d0907e7991688ee4ec7b58308d07e433cf43e4)), closes [#2722](https://github.com/Jaal-Yantra-Textiles/v2/issues/2722)
* **checkout:** cash on delivery by courier — ₹15,000 cap, ₹200 fee, where Delhivery allows it ([#2664](https://github.com/Jaal-Yantra-Textiles/v2/issues/2664)) ([0a4a23f](https://github.com/Jaal-Yantra-Textiles/v2/commit/0a4a23f6b1ec1c4041e50ac8ee9526203225184e))
* **orders:** cash on delivery wording + customer self-cancel (main store, backend) ([#2640](https://github.com/Jaal-Yantra-Textiles/v2/issues/2640)) ([3f64a73](https://github.com/Jaal-Yantra-Textiles/v2/commit/3f64a732bb900bb73beac26f4d9e865bc828fdc8)), closes [#2580](https://github.com/Jaal-Yantra-Textiles/v2/issues/2580) [nextjs-starter-medusa#46](https://github.com/nextjs-starter-medusa/issues/46)
* **e2e:** CI builds and serves the partner storefront itself; storefront specs stop reading live sites ([#2649](https://github.com/Jaal-Yantra-Textiles/v2/issues/2649)) ([b3a2496](https://github.com/Jaal-Yantra-Textiles/v2/commit/b3a24968eb92d12ee3e79a42d4f1dddf5bfe8a90)), closes [#2639](https://github.com/Jaal-Yantra-Textiles/v2/issues/2639)
* **deployment:** Cloudflare router mode for in-zone partner hosts ([#2636](https://github.com/Jaal-Yantra-Textiles/v2/issues/2636)) ([#2881](https://github.com/Jaal-Yantra-Textiles/v2/issues/2881)) ([a403abd](https://github.com/Jaal-Yantra-Textiles/v2/commit/a403abd3dccab9236ccd72cee7138078610e5aa6))
* **tracking:** Cloudflare Turnstile on the public tracking page ([#2837](https://github.com/Jaal-Yantra-Textiles/v2/issues/2837)) ([b570b37](https://github.com/Jaal-Yantra-Textiles/v2/commit/b570b378deaff8e3aa7553390a3bb8b26fe154c9))
* **#2518:** completion takes material off stock — admin door + cloth we transferred to the partner ([#2519](https://github.com/Jaal-Yantra-Textiles/v2/issues/2519)) ([40d3adc](https://github.com/Jaal-Yantra-Textiles/v2/commit/40d3adc0dfa2aff23cea018368cfe7a5c7dab77a)), closes [#2518](https://github.com/Jaal-Yantra-Textiles/v2/issues/2518)
* **admin:** create a partner as a maker and/or producer (UI + MCP) ([#2811](https://github.com/Jaal-Yantra-Textiles/v2/issues/2811)) ([38b42f0](https://github.com/Jaal-Yantra-Textiles/v2/commit/38b42f0e2ab36be50d30ea5da01ee480257e496d))
* **partner apps:** current-terms prompt + plan & billing screen ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732)) ([#2842](https://github.com/Jaal-Yantra-Textiles/v2/issues/2842)) ([23ee2a6](https://github.com/Jaal-Yantra-Textiles/v2/commit/23ee2a66959d1ef1de254d822fe9bd9543ab820e))
* **design-orders:** day-3 reminder, day-6 last call, day-7 close for unpaid orders ([#2613](https://github.com/Jaal-Yantra-Textiles/v2/issues/2613)) ([7e8e3c6](https://github.com/Jaal-Yantra-Textiles/v2/commit/7e8e3c65c685f7576f21280cca33ceaff423fccb))
* **partner-apps:** declared value + e-way bill on inventory shipments (iOS, Android) ([#2706](https://github.com/Jaal-Yantra-Textiles/v2/issues/2706)) ([fc6c93d](https://github.com/Jaal-Yantra-Textiles/v2/commit/fc6c93de5d0a2ddca833e6247a04692bce61bb07)), closes [#2705](https://github.com/Jaal-Yantra-Textiles/v2/issues/2705)
* **#2527:** DELETE /admin/partners/:id/storefront — delete a partner's store, keep the partner ([#2529](https://github.com/Jaal-Yantra-Textiles/v2/issues/2529)) ([b93b527](https://github.com/Jaal-Yantra-Textiles/v2/commit/b93b527b12d11068446c5859fcc45e016dc391f5)), closes [#2527](https://github.com/Jaal-Yantra-Textiles/v2/issues/2527)
* **oracle:** deploy to the A1 box on every merge; one switch stands AWS down ([#1085](https://github.com/Jaal-Yantra-Textiles/v2/issues/1085)) ([#2630](https://github.com/Jaal-Yantra-Textiles/v2/issues/2630)) ([90e7996](https://github.com/Jaal-Yantra-Textiles/v2/commit/90e79967e6385e440cfb5f6b22ac758135d09608))
* **#2556:** design chat holds several designs and reads pasted reference links ([#2557](https://github.com/Jaal-Yantra-Textiles/v2/issues/2557)) ([99fcbba](https://github.com/Jaal-Yantra-Textiles/v2/commit/99fcbba90ac197081f7b8044da49ff75c1b77d4c)), closes [#2556](https://github.com/Jaal-Yantra-Textiles/v2/issues/2556)
* **#2556:** design chat reads "new piece / stay / go back" with a System One judgment ([#2560](https://github.com/Jaal-Yantra-Textiles/v2/issues/2560)) ([107b18c](https://github.com/Jaal-Yantra-Textiles/v2/commit/107b18c74ac74aa52b585449f4958685e3023ec6)), closes [#2556](https://github.com/Jaal-Yantra-Textiles/v2/issues/2556)
* **partner-ui:** design preview page — skeleton loader, phone layout ([#2516](https://github.com/Jaal-Yantra-Textiles/v2/issues/2516)) ([ec1e32f](https://github.com/Jaal-Yantra-Textiles/v2/commit/ec1e32fb7bd7e53ff449e08d22e45830ee0b29b0)), closes [#2515](https://github.com/Jaal-Yantra-Textiles/v2/issues/2515) [#152](https://github.com/Jaal-Yantra-Textiles/v2/issues/152)
* **#2556:** design studio — tabs for several designs, pasted-link references ([#2558](https://github.com/Jaal-Yantra-Textiles/v2/issues/2558)) ([1e684e0](https://github.com/Jaal-Yantra-Textiles/v2/commit/1e684e07476a12ef8f59a6eb9be542d9b00dcbf4)), closes [#2556](https://github.com/Jaal-Yantra-Textiles/v2/issues/2556)
* **#2576:** design-order email lists the pieces the buyer is paying for ([#2577](https://github.com/Jaal-Yantra-Textiles/v2/issues/2577)) ([901f9d2](https://github.com/Jaal-Yantra-Textiles/v2/commit/901f9d2727db76e02bd327b243ca232926d65bef)), closes [#2576](https://github.com/Jaal-Yantra-Textiles/v2/issues/2576)
* **#2572:** design-order email QR is a real UPI intent any UPI app pays ([#2573](https://github.com/Jaal-Yantra-Textiles/v2/issues/2573)) ([8bfc454](https://github.com/Jaal-Yantra-Textiles/v2/commit/8bfc454cbba1b4d567d3eef8c99380c38366a94c)), closes [#2572](https://github.com/Jaal-Yantra-Textiles/v2/issues/2572)
* **#2564:** design-order PayU links expire in 48h, QR in the email, "expired" email after ([#2565](https://github.com/Jaal-Yantra-Textiles/v2/issues/2565)) ([285026e](https://github.com/Jaal-Yantra-Textiles/v2/commit/285026e8bd8c1060c313a1afee996d8c8410540e)), closes [#2564](https://github.com/Jaal-Yantra-Textiles/v2/issues/2564)
* **admin:** Designs 'Bundles' view, designs grouped by collated work order ([#2499](https://github.com/Jaal-Yantra-Textiles/v2/issues/2499)) ([7ace2b3](https://github.com/Jaal-Yantra-Textiles/v2/commit/7ace2b3edc58524d281849880ba28e3c3018daff))
* **partner-ios:** DTDC + India Post (manual) for inventory shipments ([#2698](https://github.com/Jaal-Yantra-Textiles/v2/issues/2698)) ([cd606b2](https://github.com/Jaal-Yantra-Textiles/v2/commit/cd606b28e7351c6ff5603e533f09b2516e8d7aa0)), closes [#2694](https://github.com/Jaal-Yantra-Textiles/v2/issues/2694) [#2700](https://github.com/Jaal-Yantra-Textiles/v2/issues/2700)
* **partner-android:** DTDC + India Post (manual) for inventory shipments ([#2699](https://github.com/Jaal-Yantra-Textiles/v2/issues/2699)) ([adf5c7c](https://github.com/Jaal-Yantra-Textiles/v2/commit/adf5c7c515017aea0e134c316a7424888dfa7e6f)), closes [#2694](https://github.com/Jaal-Yantra-Textiles/v2/issues/2694) [#2698](https://github.com/Jaal-Yantra-Textiles/v2/issues/2698) [#2700](https://github.com/Jaal-Yantra-Textiles/v2/issues/2700)
* **shipping, plans:** DTDC customer orders track themselves; plan renewal reminders; emails from updates.jaalyantra.com ([#2834](https://github.com/Jaal-Yantra-Textiles/v2/issues/2834)) ([648fb2b](https://github.com/Jaal-Yantra-Textiles/v2/commit/648fb2bdd8a73db088118885d654cf1fe948f116)), closes [#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732) [#182](https://github.com/Jaal-Yantra-Textiles/v2/issues/182)
* **shipments:** DTDC for partners; India Post booked manually (booking_pending) ([#2694](https://github.com/Jaal-Yantra-Textiles/v2/issues/2694)) ([929a3c6](https://github.com/Jaal-Yantra-Textiles/v2/commit/929a3c68319ecbf3bb52aa3a8a63156267cc45f7))
* **admin:** dye jobs screens — list, send fabric to a dyer, check, retry swap ([#2766](https://github.com/Jaal-Yantra-Textiles/v2/issues/2766)) ([#2851](https://github.com/Jaal-Yantra-Textiles/v2/issues/2851)) ([e7dd591](https://github.com/Jaal-Yantra-Textiles/v2/commit/e7dd591f9643f873de766672699883f345c164c9)), closes [#2846](https://github.com/Jaal-Yantra-Textiles/v2/issues/2846) [#2846](https://github.com/Jaal-Yantra-Textiles/v2/issues/2846)
* **shipments:** e-way bill above ₹50,000 on inventory shipments; declared value can be entered ([#2705](https://github.com/Jaal-Yantra-Textiles/v2/issues/2705)) ([687d040](https://github.com/Jaal-Yantra-Textiles/v2/commit/687d04024a43c01bf34f2c5a4ce0375940e28a86))
* **#2606:** edit a capability sample in place ([#2611](https://github.com/Jaal-Yantra-Textiles/v2/issues/2611)) ([b4b0ac8](https://github.com/Jaal-Yantra-Textiles/v2/commit/b4b0ac8144924b212a7b5004ebcf57582737528e)), closes [#2606](https://github.com/Jaal-Yantra-Textiles/v2/issues/2606)
* **partner-android:** edit each material row, real line names, sticky actions ([#2659](https://github.com/Jaal-Yantra-Textiles/v2/issues/2659)) ([#2669](https://github.com/Jaal-Yantra-Textiles/v2/issues/2669)) ([4d6dd62](https://github.com/Jaal-Yantra-Textiles/v2/commit/4d6dd62b3982aeb48ed7da9930c5aaee610b9aee))
* **partner-ios:** edit each material row, real line names, sticky actions ([#2659](https://github.com/Jaal-Yantra-Textiles/v2/issues/2659)) ([#2670](https://github.com/Jaal-Yantra-Textiles/v2/issues/2670)) ([a3bd14c](https://github.com/Jaal-Yantra-Textiles/v2/commit/a3bd14cf3b7c17c984ad3d28ee81effdb9f4517e))
* **admin:** edit Pending work notes in place from the board ([#2760](https://github.com/Jaal-Yantra-Textiles/v2/issues/2760)) ([0ef542e](https://github.com/Jaal-Yantra-Textiles/v2/commit/0ef542e2e6c39efe237a908462b0536af57def2e)), closes [#2759](https://github.com/Jaal-Yantra-Textiles/v2/issues/2759)
* **#2568:** email a design-order buyer when their deposit lands — balance due after delivery ([#2569](https://github.com/Jaal-Yantra-Textiles/v2/issues/2569)) ([e2b7e3c](https://github.com/Jaal-Yantra-Textiles/v2/commit/e2b7e3c456de9505c40c4e35fca6c32f76cf4bff)), closes [#2568](https://github.com/Jaal-Yantra-Textiles/v2/issues/2568)
* **payments:** email the buyer a pay link for a staff-built order ([#2697](https://github.com/Jaal-Yantra-Textiles/v2/issues/2697)) ([8369bf9](https://github.com/Jaal-Yantra-Textiles/v2/commit/8369bf9572d8cce9f197a1fcd63c803d190873df)), closes [#1985](https://github.com/Jaal-Yantra-Textiles/v2/issues/1985)
* **payments:** email the buyer when we refund them ([#2645](https://github.com/Jaal-Yantra-Textiles/v2/issues/2645)) ([#2652](https://github.com/Jaal-Yantra-Textiles/v2/issues/2652)) ([bddbef6](https://github.com/Jaal-Yantra-Textiles/v2/commit/bddbef6c4e3a5a72c2471ae51204e5ad76b82f1a))
* **dropship:** email the buyer who is preparing their order, with the AWB ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732)) ([#2806](https://github.com/Jaal-Yantra-Textiles/v2/issues/2806)) ([f3b1c35](https://github.com/Jaal-Yantra-Textiles/v2/commit/f3b1c35173c8ea71cecc2927b776d73f317f272f)), closes [#441](https://github.com/Jaal-Yantra-Textiles/v2/issues/441) [#182](https://github.com/Jaal-Yantra-Textiles/v2/issues/182) [#182](https://github.com/Jaal-Yantra-Textiles/v2/issues/182)
* **shipments:** email the team on India Post bookings; fix silent timeline writes; admin filter ([#2704](https://github.com/Jaal-Yantra-Textiles/v2/issues/2704)) ([3813cb1](https://github.com/Jaal-Yantra-Textiles/v2/commit/3813cb1e3d562cf1e9bf6bd96badb8aebc76ebad))
* **terms:** existing partners accept the current seller terms on their next visit ([#2832](https://github.com/Jaal-Yantra-Textiles/v2/issues/2832)) ([ac3751b](https://github.com/Jaal-Yantra-Textiles/v2/commit/ac3751b78828e62246fe195702edef6208cc36ce))
* **briefs:** extras follow the buyer across styles; a colour is charged once per order ([#2867](https://github.com/Jaal-Yantra-Textiles/v2/issues/2867)) ([521da56](https://github.com/Jaal-Yantra-Textiles/v2/commit/521da56de5321c0b55bf7dbba17ce457dfcbea9d))
* **producer:** failed maker work is reworked twice, then the money comes back; admin MCP for estimate jobs ([#2753](https://github.com/Jaal-Yantra-Textiles/v2/issues/2753)) ([#2770](https://github.com/Jaal-Yantra-Textiles/v2/issues/2770)) ([d3d4831](https://github.com/Jaal-Yantra-Textiles/v2/commit/d3d4831400f10537c02e62f29e933b8d0b01b767))
* **ops:** feedback email for past orders + fix the delivered email ([#2691](https://github.com/Jaal-Yantra-Textiles/v2/issues/2691)) ([56c0d62](https://github.com/Jaal-Yantra-Textiles/v2/commit/56c0d62ba1a3b46a06d129c0f5d90c0bbe14980c)), closes [#2689](https://github.com/Jaal-Yantra-Textiles/v2/issues/2689) [#176](https://github.com/Jaal-Yantra-Textiles/v2/issues/176) [#176](https://github.com/Jaal-Yantra-Textiles/v2/issues/176)
* **designs:** garment outline when a design-order line has no picture ([#2612](https://github.com/Jaal-Yantra-Textiles/v2/issues/2612)) ([e17ee0a](https://github.com/Jaal-Yantra-Textiles/v2/commit/e17ee0ae2d7d7cb32eb7dce3785b01a6d9ec5b9d))
* **storefront:** Genesis band gets the founder's Dharamshala photo and moves between the rails ([#2677](https://github.com/Jaal-Yantra-Textiles/v2/issues/2677)) ([0245e60](https://github.com/Jaal-Yantra-Textiles/v2/commit/0245e60468c2cce21db64ac7ef653b5c8cfbfadf))
* **storefront:** Genesis is just the photograph — no drawn ridges, trees, mist or grain ([#2679](https://github.com/Jaal-Yantra-Textiles/v2/issues/2679)) ([ddf16e2](https://github.com/Jaal-Yantra-Textiles/v2/commit/ddf16e21d9453a93ca3b092a1e172b7a96e133f8))
* **storefront:** GET /store/delivery-check — pin/postcode serviceability, ETA, COD ([#2658](https://github.com/Jaal-Yantra-Textiles/v2/issues/2658)) ([02bc36c](https://github.com/Jaal-Yantra-Textiles/v2/commit/02bc36cc1012fdb0c168281638d9a2c84d53d763))
* **inventory-orders:** goods counted in full move the order to Delivered ([#2758](https://github.com/Jaal-Yantra-Textiles/v2/issues/2758)) ([ab37269](https://github.com/Jaal-Yantra-Textiles/v2/commit/ab37269b52feb57bd04d7841e2e0098b0b22893a))
* **#2532:** GST tax invoices for orders — numbered, frozen PDF bill ([#2533](https://github.com/Jaal-Yantra-Textiles/v2/issues/2533)) ([536853d](https://github.com/Jaal-Yantra-Textiles/v2/commit/536853d5a8d90136c57936b8ac07d735228c0d34)), closes [#2532](https://github.com/Jaal-Yantra-Textiles/v2/issues/2532) [#2532](https://github.com/Jaal-Yantra-Textiles/v2/issues/2532) [#2532](https://github.com/Jaal-Yantra-Textiles/v2/issues/2532)
* **storefront:** home always shows hero, wardrobe line, media strip; partners move to footer ([#2672](https://github.com/Jaal-Yantra-Textiles/v2/issues/2672)) ([6379598](https://github.com/Jaal-Yantra-Textiles/v2/commit/637959807e23d5a8668a1a8531547f39e2b525ed))
* **partner-android:** Home dashboard, (+) action bar and Add a product ([#2717](https://github.com/Jaal-Yantra-Textiles/v2/issues/2717)) ([#2874](https://github.com/Jaal-Yantra-Textiles/v2/issues/2874)) ([58ed454](https://github.com/Jaal-Yantra-Textiles/v2/commit/58ed454f8202746071a867187bd9a97938fcc6bc))
* **partner-ui:** Home opens with action cards and the Assistant beside it ([#2737](https://github.com/Jaal-Yantra-Textiles/v2/issues/2737)) ([2ab0b87](https://github.com/Jaal-Yantra-Textiles/v2/commit/2ab0b87b9b664e713af408a1d80b48fd1aed6002))
* **storefront:** home page leads with Latest, rails show newest first ([#2496](https://github.com/Jaal-Yantra-Textiles/v2/issues/2496)) ([6322a7d](https://github.com/Jaal-Yantra-Textiles/v2/commit/6322a7d4c7375e55f67853301e5dc0236a9c38b5))
* **partner-ios:** Home, (+) action bar and Add a product; new App Store screenshots ([#2717](https://github.com/Jaal-Yantra-Textiles/v2/issues/2717)) ([#2875](https://github.com/Jaal-Yantra-Textiles/v2/issues/2875)) ([16ea2bc](https://github.com/Jaal-Yantra-Textiles/v2/commit/16ea2bc0eea1bcf3b09e02718d92b5d38353c66f)), closes [#2874](https://github.com/Jaal-Yantra-Textiles/v2/issues/2874)
* **storefront:** homepage photo grid draws from its own media folder ([#2678](https://github.com/Jaal-Yantra-Textiles/v2/issues/2678)) ([517b79b](https://github.com/Jaal-Yantra-Textiles/v2/commit/517b79b12392f8a6a8503cd9966fffdb4b940684))
* **storefront:** in-person buy link (item + code + pickup, straight to pay) ([#2695](https://github.com/Jaal-Yantra-Textiles/v2/issues/2695)) ([528d06d](https://github.com/Jaal-Yantra-Textiles/v2/commit/528d06d2fa0d9228111d1bb0f8d81f5f0038827a))
* **email:** in-person handover copy for pickup orders ([#2696](https://github.com/Jaal-Yantra-Textiles/v2/issues/2696)) ([4ebed03](https://github.com/Jaal-Yantra-Textiles/v2/commit/4ebed0333e6f25b5e6dbc64ee369588040f3d269))
* **partner-apps:** India Post booking stages + post-office drop-off hint ([#2708](https://github.com/Jaal-Yantra-Textiles/v2/issues/2708)) ([6364888](https://github.com/Jaal-Yantra-Textiles/v2/commit/6364888b589f3f82ba3382b2c3c2ae0d5faa7ced)), closes [#2707](https://github.com/Jaal-Yantra-Textiles/v2/issues/2707)
* **shipping:** India Post CEPT client — domestic + international, with UAT evidence ([#2436](https://github.com/Jaal-Yantra-Textiles/v2/issues/2436)) ([#2762](https://github.com/Jaal-Yantra-Textiles/v2/issues/2762)) ([8081c51](https://github.com/Jaal-Yantra-Textiles/v2/commit/8081c51e6dbb50ac43970e2cdcca4190bd9e0e33))
* **shipments:** India Post requests booked by our booking bot; team pays and uploads the label ([#2707](https://github.com/Jaal-Yantra-Textiles/v2/issues/2707)) ([d0f72f3](https://github.com/Jaal-Yantra-Textiles/v2/commit/d0f72f3f243a036451c2ca2311f45d03d3c2a8c8))
* **partner-android:** individual persona — tasks & shared folders with background uploads ([#2538](https://github.com/Jaal-Yantra-Textiles/v2/issues/2538)) ([4f83d40](https://github.com/Jaal-Yantra-Textiles/v2/commit/4f83d4071f8f44359fcb6cb519e65747995022e5))
* **socials:** Instagram Reels as a long-running workflow with an admin confirm step ([#2681](https://github.com/Jaal-Yantra-Textiles/v2/issues/2681)) ([3ce11b7](https://github.com/Jaal-Yantra-Textiles/v2/commit/3ce11b76ff286870b49800d79b060f8306913242))
* **partner-android:** inventory orders goods cards, faster receipts, visible filters, shipment parity ([#2526](https://github.com/Jaal-Yantra-Textiles/v2/issues/2526)) ([4f223b2](https://github.com/Jaal-Yantra-Textiles/v2/commit/4f223b2a2b75a48cb7586a3fbff369b012b4e12e))
* **estimate-jobs:** JYT keeps 15% of every maker job, taken from the maker's pay ([#2791](https://github.com/Jaal-Yantra-Textiles/v2/issues/2791)) ([#2829](https://github.com/Jaal-Yantra-Textiles/v2/issues/2829)) ([b272897](https://github.com/Jaal-Yantra-Textiles/v2/commit/b27289786bfe6fbbdf402ed4fc9315e48b577b1d))
* **inventory-transfers:** lend material to a run; the leftover comes home ([#2719](https://github.com/Jaal-Yantra-Textiles/v2/issues/2719)) ([e2d245f](https://github.com/Jaal-Yantra-Textiles/v2/commit/e2d245f790ed2188947b1e8bb262f890f15ca2f8))
* **artisans:** list a core-channel artisan on the main store, shipped by her, paid through the drop-ship rails ([#859](https://github.com/Jaal-Yantra-Textiles/v2/issues/859), [#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732)) ([#2835](https://github.com/Jaal-Yantra-Textiles/v2/issues/2835)) ([9f2041a](https://github.com/Jaal-Yantra-Textiles/v2/commit/9f2041acb9e90add2cc32de823d21f545d20b6e5))
* **mcp:** list_partners_owed forwards include_test and explains the prepaid/rounding rules ([#2816](https://github.com/Jaal-Yantra-Textiles/v2/issues/2816)) ([65f6793](https://github.com/Jaal-Yantra-Textiles/v2/commit/65f6793d356bfed87273290cdc8e2a2a5e83c80d))
* **partner-ui:** login and sign-up in a two-column card layout ([#2736](https://github.com/Jaal-Yantra-Textiles/v2/issues/2736)) ([10cd758](https://github.com/Jaal-Yantra-Textiles/v2/commit/10cd758f7cf7aadb10ad253f6b80de8b85c4c53c))
* **partners:** Made by you — makers edit production details of products sold on other stores ([#2750](https://github.com/Jaal-Yantra-Textiles/v2/issues/2750)) ([e591edc](https://github.com/Jaal-Yantra-Textiles/v2/commit/e591edc9e3c345f44042f7b667a82ecc1380d02d)), closes [#2751](https://github.com/Jaal-Yantra-Textiles/v2/issues/2751)
* **partners:** makers keep their own rate card and choose to take work from other partners ([#2753](https://github.com/Jaal-Yantra-Textiles/v2/issues/2753) S2a) ([#2754](https://github.com/Jaal-Yantra-Textiles/v2/issues/2754)) ([78fe8e5](https://github.com/Jaal-Yantra-Textiles/v2/commit/78fe8e50d4393c8e04220c4994cfe8b5637788c8))
* **#2527:** mark partner sales channels; clean up only those, never admin channels ([#2531](https://github.com/Jaal-Yantra-Textiles/v2/issues/2531)) ([fc893c1](https://github.com/Jaal-Yantra-Textiles/v2/commit/fc893c14d499bfce4134d722c4c8122191f23f7e)), closes [#2527](https://github.com/Jaal-Yantra-Textiles/v2/issues/2527)
* **partner-android:** match partner web's look + assistant chat tab ([#2712](https://github.com/Jaal-Yantra-Textiles/v2/issues/2712)) ([2a55846](https://github.com/Jaal-Yantra-Textiles/v2/commit/2a5584696201f4495b271f6cc5c68a47b131680b))
* **billing:** monthly partner bill + billing offers ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732), PR A) ([#2839](https://github.com/Jaal-Yantra-Textiles/v2/issues/2839)) ([153d214](https://github.com/Jaal-Yantra-Textiles/v2/commit/153d214f4060d06da8b8b59adf43411e2aa38c67))
* **billing:** monthly partner bill gets paid — PayU link, emails, postpaid plans ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732), PR B) ([#2840](https://github.com/Jaal-Yantra-Textiles/v2/issues/2840)) ([ee46238](https://github.com/Jaal-Yantra-Textiles/v2/commit/ee46238cdf1789924b23f23e2ae83d0e468399c2))
* **work-notes:** notes on the Pending work board, N-12 references, MCP tools ([#2625](https://github.com/Jaal-Yantra-Textiles/v2/issues/2625) S2+S3) ([#2629](https://github.com/Jaal-Yantra-Textiles/v2/issues/2629)) ([c65d845](https://github.com/Jaal-Yantra-Textiles/v2/commit/c65d845d7c8f0fce0c1e55d18fb0134e9c3e780b))
* **inventory-orders:** on approval, a line's photos fill its item's missing picture ([#2659](https://github.com/Jaal-Yantra-Textiles/v2/issues/2659)) ([#2665](https://github.com/Jaal-Yantra-Textiles/v2/issues/2665)) ([cbcb639](https://github.com/Jaal-Yantra-Textiles/v2/commit/cbcb639c6d897a3db8d36321f5a8a5394c5f35af)), closes [#2660](https://github.com/Jaal-Yantra-Textiles/v2/issues/2660)
* **#2500:** one daily reminder per design bundle, not one per design ([#2504](https://github.com/Jaal-Yantra-Textiles/v2/issues/2504)) ([f2d15e0](https://github.com/Jaal-Yantra-Textiles/v2/commit/f2d15e0d34752fb745c564d876ad33ed808fb66a)), closes [#2500](https://github.com/Jaal-Yantra-Textiles/v2/issues/2500) [#2503](https://github.com/Jaal-Yantra-Textiles/v2/issues/2503) [#152](https://github.com/Jaal-Yantra-Textiles/v2/issues/152)
* **partners:** one open shipment booking at a time (web, Android, iOS, API) ([#2713](https://github.com/Jaal-Yantra-Textiles/v2/issues/2713)) ([7aee3a2](https://github.com/Jaal-Yantra-Textiles/v2/commit/7aee3a2187dee4be876bcf4ad37ee132e827c0bd))
* **#2523:** one payment across several bills — choose the split, see what's unallocated ([#2524](https://github.com/Jaal-Yantra-Textiles/v2/issues/2524)) ([0db04ab](https://github.com/Jaal-Yantra-Textiles/v2/commit/0db04abcda64086b08faf3b091938f6c10533930)), closes [#2523](https://github.com/Jaal-Yantra-Textiles/v2/issues/2523) [#1712](https://github.com/Jaal-Yantra-Textiles/v2/issues/1712)
* **#2500:** one WhatsApp per design bundle, not one per design ([#2503](https://github.com/Jaal-Yantra-Textiles/v2/issues/2503)) ([d18e49a](https://github.com/Jaal-Yantra-Textiles/v2/commit/d18e49aa565bca405ac5a1e6797bc81f222c1afe)), closes [#2500](https://github.com/Jaal-Yantra-Textiles/v2/issues/2500) [#152](https://github.com/Jaal-Yantra-Textiles/v2/issues/152) [#2337](https://github.com/Jaal-Yantra-Textiles/v2/issues/2337)
* **briefs:** optional extras, counted only when the buyer adds them ([#2866](https://github.com/Jaal-Yantra-Textiles/v2/issues/2866)) ([f02cc22](https://github.com/Jaal-Yantra-Textiles/v2/commit/f02cc2232b95af58820e11362757fbe6b84a9e78)), closes [#2053](https://github.com/Jaal-Yantra-Textiles/v2/issues/2053)
* **#2578:** order confirmation shows pieces, payment, delivery; preview applies price overrides ([#2579](https://github.com/Jaal-Yantra-Textiles/v2/issues/2579)) ([db1f2ab](https://github.com/Jaal-Yantra-Textiles/v2/commit/db1f2abfccd871cc0eaa3c8f45687d73539f5ff6)), closes [#2578](https://github.com/Jaal-Yantra-Textiles/v2/issues/2578) [#2578](https://github.com/Jaal-Yantra-Textiles/v2/issues/2578) [#2578](https://github.com/Jaal-Yantra-Textiles/v2/issues/2578) [#2578](https://github.com/Jaal-Yantra-Textiles/v2/issues/2578) [#158](https://github.com/Jaal-Yantra-Textiles/v2/issues/158)
* **design-orders:** order email explains when the cloth is still being woven ([#2626](https://github.com/Jaal-Yantra-Textiles/v2/issues/2626)) ([#2627](https://github.com/Jaal-Yantra-Textiles/v2/issues/2627)) ([0d35db0](https://github.com/Jaal-Yantra-Textiles/v2/commit/0d35db03b4c0bc774c7b5389096a1a277e2815fd))
* **tracking:** our own public AWB tracking page (track.cicilabel.com/track/<awb>) ([#2702](https://github.com/Jaal-Yantra-Textiles/v2/issues/2702)) ([16ced8f](https://github.com/Jaal-Yantra-Textiles/v2/commit/16ced8f7db2620da5cfb114d27ecdec1de61b567))
* **storefront:** painted poppy hero on /pages + mobile store filter sheet ([#2692](https://github.com/Jaal-Yantra-Textiles/v2/issues/2692)) ([06cafbd](https://github.com/Jaal-Yantra-Textiles/v2/commit/06cafbde74babf819c2018d40d3f5e6ba8a79001))
* **#2500:** partner Android — bundles view (one row per design, bulk accept/start/finish) ([#2521](https://github.com/Jaal-Yantra-Textiles/v2/issues/2521)) ([9ca6de5](https://github.com/Jaal-Yantra-Textiles/v2/commit/9ca6de5a2f93d334a4dfecaa093e7d65df6e6920)), closes [#2500](https://github.com/Jaal-Yantra-Textiles/v2/issues/2500)
* **#2596:** partner capability rates, technique vocabulary, index-backed search + recipe preview ([#2603](https://github.com/Jaal-Yantra-Textiles/v2/issues/2603)) ([a338197](https://github.com/Jaal-Yantra-Textiles/v2/commit/a33819799a20014468fdac2485202298dafa86fa)), closes [#2596](https://github.com/Jaal-Yantra-Textiles/v2/issues/2596)
* **#2500:** partner iOS — bundles view (one row per design, bulk accept/start/finish) ([#2520](https://github.com/Jaal-Yantra-Textiles/v2/issues/2520)) ([5a232c0](https://github.com/Jaal-Yantra-Textiles/v2/commit/5a232c0300aa321d87e780bb560810eb8df46ecf)), closes [#2500](https://github.com/Jaal-Yantra-Textiles/v2/issues/2500)
* **admin:** partner page shows monthly bills and offers ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732)) ([#2841](https://github.com/Jaal-Yantra-Textiles/v2/issues/2841)) ([5de294b](https://github.com/Jaal-Yantra-Textiles/v2/commit/5de294b786abbd3bfc9fcfa74ae0dc70798e5eee))
* **#2500:** partner sees a run's planned sizes before completing it ([#2508](https://github.com/Jaal-Yantra-Textiles/v2/issues/2508)) ([391a766](https://github.com/Jaal-Yantra-Textiles/v2/commit/391a766cccae1f5118c3d002fca3991a3e9de98b)), closes [#2500](https://github.com/Jaal-Yantra-Textiles/v2/issues/2500) [#2505](https://github.com/Jaal-Yantra-Textiles/v2/issues/2505)
* **partner-apps:** partners add local materials with price + specs to a design or run ([#2773](https://github.com/Jaal-Yantra-Textiles/v2/issues/2773)) ([#2774](https://github.com/Jaal-Yantra-Textiles/v2/issues/2774)) ([bd4216b](https://github.com/Jaal-Yantra-Textiles/v2/commit/bd4216bf9eb740e0067ff13f239b4f826d62c118))
* **inventory-orders:** partners propose new items + photos; admin sorts before approval ([#2659](https://github.com/Jaal-Yantra-Textiles/v2/issues/2659) S1) ([#2660](https://github.com/Jaal-Yantra-Textiles/v2/issues/2660)) ([c7bae9d](https://github.com/Jaal-Yantra-Textiles/v2/commit/c7bae9d8a854648b07292eaeacd44ff25d16e5ae)), closes [#1752](https://github.com/Jaal-Yantra-Textiles/v2/issues/1752) [#1752](https://github.com/Jaal-Yantra-Textiles/v2/issues/1752) [#2661](https://github.com/Jaal-Yantra-Textiles/v2/issues/2661)
* **#2543:** passwordless email sign-in for design-studio buyers (phase 2) ([#2547](https://github.com/Jaal-Yantra-Textiles/v2/issues/2547)) ([7f71463](https://github.com/Jaal-Yantra-Textiles/v2/commit/7f714631c289abde9583594f0dcb82b01b4aa269)), closes [#2543](https://github.com/Jaal-Yantra-Textiles/v2/issues/2543)
* **payouts:** pay sellers their share of sales on their own store ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732)) ([#2800](https://github.com/Jaal-Yantra-Textiles/v2/issues/2800)) ([2cc6dfa](https://github.com/Jaal-Yantra-Textiles/v2/commit/2cc6dfadb7fa3d23f3c542d20e54c34027220ad6))
* **dropship:** pay the supplier once a drop-ship order ships ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732)) ([#2798](https://github.com/Jaal-Yantra-Textiles/v2/issues/2798)) ([6b10653](https://github.com/Jaal-Yantra-Textiles/v2/commit/6b1065310093832629b437686d9c615c0648fe5c))
* **#2580:** PayU refund + refund-status methods from the docs ([#2581](https://github.com/Jaal-Yantra-Textiles/v2/issues/2581)) ([4199337](https://github.com/Jaal-Yantra-Textiles/v2/commit/4199337f8dccaba71f572c67c8e805c4723c164b)), closes [#2580](https://github.com/Jaal-Yantra-Textiles/v2/issues/2580) [#158](https://github.com/Jaal-Yantra-Textiles/v2/issues/158) [#2580](https://github.com/Jaal-Yantra-Textiles/v2/issues/2580)
* **queues:** Pending work board — everything waiting, on one canvas ([#2625](https://github.com/Jaal-Yantra-Textiles/v2/issues/2625) S1) ([#2628](https://github.com/Jaal-Yantra-Textiles/v2/issues/2628)) ([9a97d2e](https://github.com/Jaal-Yantra-Textiles/v2/commit/9a97d2e7143792eae790eb57d2f6fc2d61770812))
* **payments:** per-order paid/unpaid summary + record_partner_payment MCP ([#2775](https://github.com/Jaal-Yantra-Textiles/v2/issues/2775)) ([#2776](https://github.com/Jaal-Yantra-Textiles/v2/issues/2776)) ([2cb1cb3](https://github.com/Jaal-Yantra-Textiles/v2/commit/2cb1cb364d57603a6c9e87adec380e54e5c77436))
* **ai:** per-platform extra_body — switch off GLM thinking for chat ([#2549](https://github.com/Jaal-Yantra-Textiles/v2/issues/2549)) ([fa71e4f](https://github.com/Jaal-Yantra-Textiles/v2/commit/fa71e4ffa46d7c8c312717ef7b64948877fae596))
* **partners:** pickup-only addresses beside a partner's home warehouse ([#2818](https://github.com/Jaal-Yantra-Textiles/v2/issues/2818)) ([948631f](https://github.com/Jaal-Yantra-Textiles/v2/commit/948631fe5eaa8715a8dbbb96cd65be004d4b1369))
* **partner-ios:** port tasks, shared folders and payments from Android ([#2799](https://github.com/Jaal-Yantra-Textiles/v2/issues/2799)) ([7ccc176](https://github.com/Jaal-Yantra-Textiles/v2/commit/7ccc176afb7c3892e35c9e5cee57e1fc4efd1f8e))
* **storefront:** postcard, Genesis in Dharamshala, the making pillars (+ polish) ([#2676](https://github.com/Jaal-Yantra-Textiles/v2/issues/2676)) ([d6ced7f](https://github.com/Jaal-Yantra-Textiles/v2/commit/d6ced7fb296e853ec0b179c5055b9cd27f8dc1b6))
* **quotes:** producer enquiries — admin asks for a producer, suppliers quote, producer accepts & pays ([#2856](https://github.com/Jaal-Yantra-Textiles/v2/issues/2856)) ([#2857](https://github.com/Jaal-Yantra-Textiles/v2/issues/2857)) ([0409f86](https://github.com/Jaal-Yantra-Textiles/v2/commit/0409f86b20fb58be6fd22dc7e618507faf4faaf8))
* **partners:** producer partners order materials from other partners ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732) S1a) ([#2733](https://github.com/Jaal-Yantra-Textiles/v2/issues/2733)) ([5f1e136](https://github.com/Jaal-Yantra-Textiles/v2/commit/5f1e136f60d6a9448c1ba8e4795edeef7fe97df2))
* **partners:** producers ask makers for estimates priced from their own rate cards ([#2753](https://github.com/Jaal-Yantra-Textiles/v2/issues/2753) S2c) ([#2763](https://github.com/Jaal-Yantra-Textiles/v2/issues/2763)) ([5dc03b8](https://github.com/Jaal-Yantra-Textiles/v2/commit/5dc03b81380b7c76b5c88e04b6a4111106cc2c22))
* **partners:** producers pay one bill through JYT; paid orders go to their suppliers ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732) S1b) ([#2735](https://github.com/Jaal-Yantra-Textiles/v2/issues/2735)) ([ce8109b](https://github.com/Jaal-Yantra-Textiles/v2/commit/ce8109bb2fabb3781ba9839b99502ec1b61597c4))
* **partner-ui:** Purchases — producers order materials from other partners ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732) S1) ([#2734](https://github.com/Jaal-Yantra-Textiles/v2/issues/2734)) ([b8bd4b3](https://github.com/Jaal-Yantra-Textiles/v2/commit/b8bd4b3cfcacb62f03337800c1f19de818410b3a)), closes [#2733](https://github.com/Jaal-Yantra-Textiles/v2/issues/2733)
* **#2608:** quote briefs — multi-partner, pre-price brief with estimates, CRM intake and email ([#2609](https://github.com/Jaal-Yantra-Textiles/v2/issues/2609)) ([d5e3af0](https://github.com/Jaal-Yantra-Textiles/v2/commit/d5e3af00f48810a91d78c7944280504d47ee15a4)), closes [#2608](https://github.com/Jaal-Yantra-Textiles/v2/issues/2608) [#2608](https://github.com/Jaal-Yantra-Textiles/v2/issues/2608) [#2608](https://github.com/Jaal-Yantra-Textiles/v2/issues/2608) [#2608](https://github.com/Jaal-Yantra-Textiles/v2/issues/2608) [#2608](https://github.com/Jaal-Yantra-Textiles/v2/issues/2608) [#2608](https://github.com/Jaal-Yantra-Textiles/v2/issues/2608) [#2444](https://github.com/Jaal-Yantra-Textiles/v2/issues/2444) [#2608](https://github.com/Jaal-Yantra-Textiles/v2/issues/2608)
* **#2500:** read-only moodboard preview link for a bundle or one design ([#2515](https://github.com/Jaal-Yantra-Textiles/v2/issues/2515)) ([b6656d4](https://github.com/Jaal-Yantra-Textiles/v2/commit/b6656d45a55a887248b13057cda36f5e0ff4d34d)), closes [#2500](https://github.com/Jaal-Yantra-Textiles/v2/issues/2500) [#2017](https://github.com/Jaal-Yantra-Textiles/v2/issues/2017)
* **#2570:** record a design-order deposit received by bank transfer ([#2571](https://github.com/Jaal-Yantra-Textiles/v2/issues/2571)) ([e793de8](https://github.com/Jaal-Yantra-Textiles/v2/commit/e793de84d4c5b9fceea36e0e957d8f819bae8c4a)), closes [#2570](https://github.com/Jaal-Yantra-Textiles/v2/issues/2570) [#2568](https://github.com/Jaal-Yantra-Textiles/v2/issues/2568) [#2570](https://github.com/Jaal-Yantra-Textiles/v2/issues/2570)
* **payouts:** record money paid ahead of an order's terms (paid_ahead_note) ([#2817](https://github.com/Jaal-Yantra-Textiles/v2/issues/2817)) ([3ce876a](https://github.com/Jaal-Yantra-Textiles/v2/commit/3ce876a4bddab12fe786cd1699f17d24e98e6000))
* **ops:** refresh-open-run-size-plan brings pre-[#2505](https://github.com/Jaal-Yantra-Textiles/v2/issues/2505) open runs up to date ([#2511](https://github.com/Jaal-Yantra-Textiles/v2/issues/2511)) ([025e2b2](https://github.com/Jaal-Yantra-Textiles/v2/commit/025e2b2711bf354e4a5f623a5419d19c946ba18b)), closes [#2509](https://github.com/Jaal-Yantra-Textiles/v2/issues/2509) [#152](https://github.com/Jaal-Yantra-Textiles/v2/issues/152)
* **producer:** retire the self-serve "outsourced" run — makers via estimates only ([#2753](https://github.com/Jaal-Yantra-Textiles/v2/issues/2753)) ([#2765](https://github.com/Jaal-Yantra-Textiles/v2/issues/2765)) ([aebb221](https://github.com/Jaal-Yantra-Textiles/v2/commit/aebb2213029ea312f74ba0a1ee86d4bf2e39d829))
* **spec:** saving a product spec refreshes the partner storefront showing it ([#2693](https://github.com/Jaal-Yantra-Textiles/v2/issues/2693)) ([5d5e947](https://github.com/Jaal-Yantra-Textiles/v2/commit/5d5e947f916c92bf74fe2c14d4b333e65bbf1762))
* **storefront:** self-host cicilabel.com on the Frankfurt origin box ([#2880](https://github.com/Jaal-Yantra-Textiles/v2/issues/2880)) ([569dce5](https://github.com/Jaal-Yantra-Textiles/v2/commit/569dce56a637d2d8d0674104479e00aba4bc1259))
* **design-orders:** sell shop products on a design order, from stock or made to order ([#2595](https://github.com/Jaal-Yantra-Textiles/v2/issues/2595) S1) ([#2822](https://github.com/Jaal-Yantra-Textiles/v2/issues/2822)) ([cf23ac7](https://github.com/Jaal-Yantra-Textiles/v2/commit/cf23ac719ff05161b5b9e52edd66c8d068ef1e87))
* **dropship:** sellers can find makers who drop-ship ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732)) ([#2801](https://github.com/Jaal-Yantra-Textiles/v2/issues/2801)) ([25ff1b9](https://github.com/Jaal-Yantra-Textiles/v2/commit/25ff1b9fa8353f366e21e7923805f80954e11fc6))
* **companies:** send an update letter to a company's investors ([#2514](https://github.com/Jaal-Yantra-Textiles/v2/issues/2514)) ([e9436aa](https://github.com/Jaal-Yantra-Textiles/v2/commit/e9436aab2a15ca74e74022e10fa12e97dcb5521a))
* **dye-jobs:** send fabric to a dyer, get it back as the dyed colour ([#2766](https://github.com/Jaal-Yantra-Textiles/v2/issues/2766)) ([#2846](https://github.com/Jaal-Yantra-Textiles/v2/issues/2846)) ([72b37df](https://github.com/Jaal-Yantra-Textiles/v2/commit/72b37dfe11a6cecf455fb855cbd142ab339d767c))
* **production-runs:** set a run's issued materials aside at the partner's location ([#2718](https://github.com/Jaal-Yantra-Textiles/v2/issues/2718)) ([6476d43](https://github.com/Jaal-Yantra-Textiles/v2/commit/6476d430f5e3e61cacc25a1b7a00e88c3c9f83e3))
* **partners:** Ship for sellers — a drop-ship supplier books the label from their own portal ([#2749](https://github.com/Jaal-Yantra-Textiles/v2/issues/2749)) ([733b4a1](https://github.com/Jaal-Yantra-Textiles/v2/commit/733b4a1f37ddf8e747c82ac8eeeac94beef3ad48)), closes [#2745](https://github.com/Jaal-Yantra-Textiles/v2/issues/2745)
* **quotes:** show GST and the total to pay on buying-request quotes ([#2858](https://github.com/Jaal-Yantra-Textiles/v2/issues/2858)) ([#2872](https://github.com/Jaal-Yantra-Textiles/v2/issues/2872)) ([21c86b3](https://github.com/Jaal-Yantra-Textiles/v2/commit/21c86b3fe7decd1c48e3c56a7f152ef9891be3b4))
* **partner-ui:** sidebar fits the partner through the menu view config ([#2808](https://github.com/Jaal-Yantra-Textiles/v2/issues/2808)) ([#2820](https://github.com/Jaal-Yantra-Textiles/v2/issues/2820)) ([a5140c9](https://github.com/Jaal-Yantra-Textiles/v2/commit/a5140c9d8a2ffd85c7d6e3a2f18f3ffe0d96e675))
* **partner-android:** sign up, first-run onboarding and store setup in the app ([#2717](https://github.com/Jaal-Yantra-Textiles/v2/issues/2717)) ([#2728](https://github.com/Jaal-Yantra-Textiles/v2/issues/2728)) ([fadd1f8](https://github.com/Jaal-Yantra-Textiles/v2/commit/fadd1f8393888e1db24d9f7cdff249813d9db26d))
* **partners:** sign-up page shows the producer / maker deal from "Have it made" ([#2753](https://github.com/Jaal-Yantra-Textiles/v2/issues/2753)) ([#2789](https://github.com/Jaal-Yantra-Textiles/v2/issues/2789)) ([08c9061](https://github.com/Jaal-Yantra-Textiles/v2/commit/08c90615b287989c15b8ae7f3a0c38b2f4d9ef28))
* **#2500:** split each bundled design's pieces across its sizes ([#2505](https://github.com/Jaal-Yantra-Textiles/v2/issues/2505)) ([8834f6a](https://github.com/Jaal-Yantra-Textiles/v2/commit/8834f6ab922bdd6986d670221ce425b1f8a16fc0)), closes [#2500](https://github.com/Jaal-Yantra-Textiles/v2/issues/2500) [#2500](https://github.com/Jaal-Yantra-Textiles/v2/issues/2500) [#152](https://github.com/Jaal-Yantra-Textiles/v2/issues/152) [#2271](https://github.com/Jaal-Yantra-Textiles/v2/issues/2271) [#2500](https://github.com/Jaal-Yantra-Textiles/v2/issues/2500)
* **partner-ios:** stay signed in; run cost preview; shipments; incoming deliveries ([#2332](https://github.com/Jaal-Yantra-Textiles/v2/issues/2332)) ([dd287be](https://github.com/Jaal-Yantra-Textiles/v2/commit/dd287bee0b3a2b5c438508ec904f73ce9af1c8cd))
* **partners:** suppliers are paid for a producer's purchase only after our quality check ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732) S1c) ([#2739](https://github.com/Jaal-Yantra-Textiles/v2/issues/2739)) ([714252a](https://github.com/Jaal-Yantra-Textiles/v2/commit/714252a831de438969cf9473502bb3c0bb276bf6))
* **terms:** supply terms for partners who make for JYT ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732)) ([#2844](https://github.com/Jaal-Yantra-Textiles/v2/issues/2844)) ([ce9d11a](https://github.com/Jaal-Yantra-Textiles/v2/commit/ce9d11abb3a973ec78aab984a7a580b08cdd996f))
* **#2527:** switch a partner's store on/off from the partner page ([#2530](https://github.com/Jaal-Yantra-Textiles/v2/issues/2530)) ([57663ad](https://github.com/Jaal-Yantra-Textiles/v2/commit/57663adc91b5f07c8571f79e3316f0bdf500b434)), closes [#2527](https://github.com/Jaal-Yantra-Textiles/v2/issues/2527)
* **#2532:** tax invoice emails — PDF attached, own order-tax-invoice template ([#2535](https://github.com/Jaal-Yantra-Textiles/v2/issues/2535)) ([c3b8ecb](https://github.com/Jaal-Yantra-Textiles/v2/commit/c3b8ecb74c6155fb661b60443a844025c859d75f)), closes [#2532](https://github.com/Jaal-Yantra-Textiles/v2/issues/2532) [#2532](https://github.com/Jaal-Yantra-Textiles/v2/issues/2532) [#2532](https://github.com/Jaal-Yantra-Textiles/v2/issues/2532) [#2532](https://github.com/Jaal-Yantra-Textiles/v2/issues/2532) [#2532](https://github.com/Jaal-Yantra-Textiles/v2/issues/2532) [#2532](https://github.com/Jaal-Yantra-Textiles/v2/issues/2532)
* **dropship:** tell the maker about a new drop-ship order, remind once ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732)) ([#2802](https://github.com/Jaal-Yantra-Textiles/v2/issues/2802)) ([c5ae333](https://github.com/Jaal-Yantra-Textiles/v2/commit/c5ae333116a01e2cb06c8543b33a38056a48dc70))
* **partners:** tell the producer what happened to their materials ([#2732](https://github.com/Jaal-Yantra-Textiles/v2/issues/2732)) ([#2862](https://github.com/Jaal-Yantra-Textiles/v2/issues/2862)) ([d3e7507](https://github.com/Jaal-Yantra-Textiles/v2/commit/d3e750748f0bf327af4bb15a2a0f5cc02c742334))
* **partner-apps:** terms tick at Android sign-up; no Start/Finish on a producer's maker job ([#2831](https://github.com/Jaal-Yantra-Textiles/v2/issues/2831)) ([29ce067](https://github.com/Jaal-Yantra-Textiles/v2/commit/29ce0670e329923acb3e1e2f0f00c822299616b6)), closes [#2804](https://github.com/Jaal-Yantra-Textiles/v2/issues/2804) [#2767](https://github.com/Jaal-Yantra-Textiles/v2/issues/2767)
* **oracle:** the A1 box deploys itself — pull, not SSH push ([#1085](https://github.com/Jaal-Yantra-Textiles/v2/issues/1085)) ([#2631](https://github.com/Jaal-Yantra-Textiles/v2/issues/2631)) ([8e74504](https://github.com/Jaal-Yantra-Textiles/v2/commit/8e745042cd66c5f43593162e2c7480da8087ac2d))
* **producer:** the producer checks the maker's work before the balance; maker paid after ([#2753](https://github.com/Jaal-Yantra-Textiles/v2/issues/2753)) ([#2769](https://github.com/Jaal-Yantra-Textiles/v2/issues/2769)) ([4689f1e](https://github.com/Jaal-Yantra-Textiles/v2/commit/4689f1e9c3d85a8da0d9f65571625e81e3af9566))
* **partner-ios:** update order quantities, add items not on the order, attach photos ([#2659](https://github.com/Jaal-Yantra-Textiles/v2/issues/2659)) ([#2662](https://github.com/Jaal-Yantra-Textiles/v2/issues/2662)) ([b39b971](https://github.com/Jaal-Yantra-Textiles/v2/commit/b39b971d2db480c9432cb06a5a16fdb1f93195ed)), closes [#2660](https://github.com/Jaal-Yantra-Textiles/v2/issues/2660)
* **partner-android:** update order quantities, add items not on the order, attach photos ([#2659](https://github.com/Jaal-Yantra-Textiles/v2/issues/2659)) ([#2663](https://github.com/Jaal-Yantra-Textiles/v2/issues/2663)) ([fe7623f](https://github.com/Jaal-Yantra-Textiles/v2/commit/fe7623fbfb42a7e465c326a0788024458cc138ff)), closes [#2660](https://github.com/Jaal-Yantra-Textiles/v2/issues/2660)
* **#2541:** white-label hang tags — brand profiles, maker story, care, blank MRP, print from an order ([#2542](https://github.com/Jaal-Yantra-Textiles/v2/issues/2542)) ([a650f50](https://github.com/Jaal-Yantra-Textiles/v2/commit/a650f50c61611635d097209fc48d363178992403)), closes [#2541](https://github.com/Jaal-Yantra-Textiles/v2/issues/2541) [#2541](https://github.com/Jaal-Yantra-Textiles/v2/issues/2541) [#2541](https://github.com/Jaal-Yantra-Textiles/v2/issues/2541)
* **plans:** yearly partner plan — ₹10,000/year, periods follow the plan's interval ([#2838](https://github.com/Jaal-Yantra-Textiles/v2/issues/2838)) ([44ba721](https://github.com/Jaal-Yantra-Textiles/v2/commit/44ba72175edbdd269a463bafaf3ccd5634b4e16a))


### Performance Improvements

* **build:** backend-only image; cache dependencies apart from source; registry build cache ([#2784](https://github.com/Jaal-Yantra-Textiles/v2/issues/2784)) ([37e09f0](https://github.com/Jaal-Yantra-Textiles/v2/commit/37e09f0ce5b65f3d22ab824b27e995f4f0137b60))
* **infra:** medusa-server count 2-4 → 1-2, data-driven ([#2582](https://github.com/Jaal-Yantra-Textiles/v2/issues/2582)) ([2d5b60c](https://github.com/Jaal-Yantra-Textiles/v2/commit/2d5b60cc69b2ab87202018bb3f049c4359933c7e))
* **storefront:** stop prebuilding ~9,500 pages; middleware → proxy (Next 16) ([#2616](https://github.com/Jaal-Yantra-Textiles/v2/issues/2616)) ([cf7040b](https://github.com/Jaal-Yantra-Textiles/v2/commit/cf7040b0597f93d535684b309ca67e7181aab4a9))

## [13.185.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.185.0...v13.185.1) (2026-11-01)


### Bug Fixes

* **storefront:** a completed cart reads as no cart ([#2489](https://github.com/Jaal-Yantra-Textiles/v2/issues/2489)) ([80a6275](https://github.com/Jaal-Yantra-Textiles/v2/commit/80a62755acf4f59d17fd8e2501f26d85797d9e1d)), closes [#149](https://github.com/Jaal-Yantra-Textiles/v2/issues/149)
* **payouts:** partner screen stops re-offering billed units; ledger ignores cancelled payments; person MCP tools ([#2480](https://github.com/Jaal-Yantra-Textiles/v2/issues/2480)) ([#2491](https://github.com/Jaal-Yantra-Textiles/v2/issues/2491)) ([1d03dac](https://github.com/Jaal-Yantra-Textiles/v2/commit/1d03daca84a4680a89df12f1fcdba895d370c867)), closes [#2486](https://github.com/Jaal-Yantra-Textiles/v2/issues/2486)

# [13.185.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.184.1...v13.185.0) (2026-10-31)


### Features

* **payouts:** "Who to pay" — every partner we owe, most first ([#2480](https://github.com/Jaal-Yantra-Textiles/v2/issues/2480) S1) ([#2486](https://github.com/Jaal-Yantra-Textiles/v2/issues/2486)) ([6682e8c](https://github.com/Jaal-Yantra-Textiles/v2/commit/6682e8c2add3c9c90360d41ec82e7883c3f0f24d))

## [13.184.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.184.0...v13.184.1) (2026-10-31)


### Bug Fixes

* **storefront:** long variant names no longer overflow their buttons ([#2484](https://github.com/Jaal-Yantra-Textiles/v2/issues/2484)) ([a820406](https://github.com/Jaal-Yantra-Textiles/v2/commit/a820406e6ec375373079e08468b3eba7fc6e767c))
* **admin:** the admin feed no longer lists partners' bell notifications ([#2485](https://github.com/Jaal-Yantra-Textiles/v2/issues/2485)) ([05d1f1d](https://github.com/Jaal-Yantra-Textiles/v2/commit/05d1f1ddfe19530cee493467633969201d6b97f3))

# [13.184.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.183.0...v13.184.0) (2026-10-31)


### Bug Fixes

* **storefront:** broken product photos from a doubled Cloudflare image prefix ([#2481](https://github.com/Jaal-Yantra-Textiles/v2/issues/2481)) ([ad9606a](https://github.com/Jaal-Yantra-Textiles/v2/commit/ad9606a83fd19c9759c88637b60d06c881e0e406))
* **cart-recovery:** patch the canvas copy of the classify node, the one that runs ([#2472](https://github.com/Jaal-Yantra-Textiles/v2/issues/2472)) ([8261048](https://github.com/Jaal-Yantra-Textiles/v2/commit/8261048872247b2e75f3aeb0d03494c82b771e53)), closes [#2185](https://github.com/Jaal-Yantra-Textiles/v2/issues/2185)


### Features

* **production-runs:** a full receipt releases the runs waiting on those goods ([#2474](https://github.com/Jaal-Yantra-Textiles/v2/issues/2474)) ([d0b3852](https://github.com/Jaal-Yantra-Textiles/v2/commit/d0b385233e1c5938fe26f478e1c529c61e8c87c8)), closes [#2115](https://github.com/Jaal-Yantra-Textiles/v2/issues/2115) [#2286](https://github.com/Jaal-Yantra-Textiles/v2/issues/2286)
* **production-runs:** admins can correct a completed run's per-size/colour split ([#2482](https://github.com/Jaal-Yantra-Textiles/v2/issues/2482)) ([6704bf6](https://github.com/Jaal-Yantra-Textiles/v2/commit/6704bf6094382861caf375370dc86c9d1e0b765b))
* **design-orders:** cancelled design orders locked everywhere, MCP cancel tools, buyer told on cancel/revoke ([#2475](https://github.com/Jaal-Yantra-Textiles/v2/issues/2475)) ([d335573](https://github.com/Jaal-Yantra-Textiles/v2/commit/d33557387e32a8f87722c022cd968de0725cd959))
* **orders:** email the buyer an itemised invoice with the balance pay link ([#2483](https://github.com/Jaal-Yantra-Textiles/v2/issues/2483)) ([b1778ca](https://github.com/Jaal-Yantra-Textiles/v2/commit/b1778ca1c5a66dc7614fcad2fde0abe3a50f1888)), closes [#101](https://github.com/Jaal-Yantra-Textiles/v2/issues/101)
* **designs:** no product for a partner's design while their store is off ([#2477](https://github.com/Jaal-Yantra-Textiles/v2/issues/2477)) ([#2478](https://github.com/Jaal-Yantra-Textiles/v2/issues/2478)) ([6f6e30a](https://github.com/Jaal-Yantra-Textiles/v2/commit/6f6e30a0629fcff1d1457a9d6ca50cff007ed829))
* **product-spec:** priced spec choices — logo embroidery setup fee + per-piece ([#2456](https://github.com/Jaal-Yantra-Textiles/v2/issues/2456)) ([#2470](https://github.com/Jaal-Yantra-Textiles/v2/issues/2470)) ([c7a5599](https://github.com/Jaal-Yantra-Textiles/v2/commit/c7a559977317a7aa8c3bd83c502e5855043a7114))
* **designs:** re-point a design at an existing product ([#2477](https://github.com/Jaal-Yantra-Textiles/v2/issues/2477) part 2) ([#2479](https://github.com/Jaal-Yantra-Textiles/v2/issues/2479)) ([5e1f466](https://github.com/Jaal-Yantra-Textiles/v2/commit/5e1f466c4dd9f8c31643d54a96a3f1fd5472ce70))
* **designs:** welcome letter when a customer is associated with a design ([#2471](https://github.com/Jaal-Yantra-Textiles/v2/issues/2471)) ([9ca3975](https://github.com/Jaal-Yantra-Textiles/v2/commit/9ca3975c9cd6b601b2a222d472ff4d8afc763d86))

# [13.183.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.182.0...v13.183.0) (2026-10-28)


### Bug Fixes

* **design-orders:** add-missing-design-order-tax can re-state a line's quantity ([#2469](https://github.com/Jaal-Yantra-Textiles/v2/issues/2469)) ([8612308](https://github.com/Jaal-Yantra-Textiles/v2/commit/8612308106a4bc7c740d43a83471cdf67a0622dc)), closes [#148](https://github.com/Jaal-Yantra-Textiles/v2/issues/148) [#1937](https://github.com/Jaal-Yantra-Textiles/v2/issues/1937)
* **design-orders:** GST on pickup design orders + approval email to the order desk ([#2467](https://github.com/Jaal-Yantra-Textiles/v2/issues/2467)) ([7d0b6e6](https://github.com/Jaal-Yantra-Textiles/v2/commit/7d0b6e602166500d748ff23d75f48147d1063758)), closes [#148](https://github.com/Jaal-Yantra-Textiles/v2/issues/148)


### Features

* **deposits:** fixed-amount design-order deposit + repair a placed order's missing GST ([#2468](https://github.com/Jaal-Yantra-Textiles/v2/issues/2468)) ([3fd2bb7](https://github.com/Jaal-Yantra-Textiles/v2/commit/3fd2bb7b38d2e8939a0c4ee3fc846d171679680c)), closes [#148](https://github.com/Jaal-Yantra-Textiles/v2/issues/148) [#2467](https://github.com/Jaal-Yantra-Textiles/v2/issues/2467)

# [13.182.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.181.0...v13.182.0) (2026-10-27)


### Bug Fixes

* **deposits:** a design-order deposit is the % of the total at checkout, not when it was set ([#2465](https://github.com/Jaal-Yantra-Textiles/v2/issues/2465)) ([5bfee44](https://github.com/Jaal-Yantra-Textiles/v2/commit/5bfee443ce394f8e5b6d7f33f6355a7afdefb48a)), closes [#2462](https://github.com/Jaal-Yantra-Textiles/v2/issues/2462)


### Features

* **orders:** customer approves or rejects finished goods from an email link ([#2463](https://github.com/Jaal-Yantra-Textiles/v2/issues/2463)) ([#2464](https://github.com/Jaal-Yantra-Textiles/v2/issues/2464)) ([39e1ec5](https://github.com/Jaal-Yantra-Textiles/v2/commit/39e1ec55fdceca90d0316591398d503a8c8ce80d))
* **design-orders:** take a deposit on a design order through its own checkout link ([#2462](https://github.com/Jaal-Yantra-Textiles/v2/issues/2462)) ([73e172d](https://github.com/Jaal-Yantra-Textiles/v2/commit/73e172d7747e98523efe3315ec3926ab5a3f6eb1))

# [13.181.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.180.0...v13.181.0) (2026-10-27)


### Bug Fixes

* **admin:** design orders list shows cancelled quotes as Cancelled ([#2460](https://github.com/Jaal-Yantra-Textiles/v2/issues/2460)) ([bc8c629](https://github.com/Jaal-Yantra-Textiles/v2/commit/bc8c629bd8f29de37a51d8c59439deba96efa6cd))
* **admin:** marking a partner task completed stamps completed_at ([#2461](https://github.com/Jaal-Yantra-Textiles/v2/issues/2461)) ([716636e](https://github.com/Jaal-Yantra-Textiles/v2/commit/716636e5a168ea17676a114c9694e63f5230ac4c))


### Features

* **ops:** data plumbing job to correct a placed order's shipping country ([#2458](https://github.com/Jaal-Yantra-Textiles/v2/issues/2458)) ([d48ee31](https://github.com/Jaal-Yantra-Textiles/v2/commit/d48ee318c096ae092584eb2ae0e4e017814c7acd)), closes [#123](https://github.com/Jaal-Yantra-Textiles/v2/issues/123)

# [13.180.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.179.1...v13.180.0) (2026-10-26)


### Bug Fixes

* **admin:** inventory order lines show the item's current name, not the name it had when ordered ([#2454](https://github.com/Jaal-Yantra-Textiles/v2/issues/2454)) ([dba1f29](https://github.com/Jaal-Yantra-Textiles/v2/commit/dba1f2995d7e20695ceef55b2c1a450d4018b21d))


### Features

* **partner-tasks:** a partner task can be done for a production run, without becoming a run step ([#2451](https://github.com/Jaal-Yantra-Textiles/v2/issues/2451)) ([#2452](https://github.com/Jaal-Yantra-Textiles/v2/issues/2452)) ([22dc3cd](https://github.com/Jaal-Yantra-Textiles/v2/commit/22dc3cdb51ff3278adb57621e1b7eb6d2ea44ab4))

## [13.179.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.179.0...v13.179.1) (2026-10-22)


### Bug Fixes

* **storefront:** impact per piece counts the same pieces once when each stage is its own batch ([#2450](https://github.com/Jaal-Yantra-Textiles/v2/issues/2450)) ([804b491](https://github.com/Jaal-Yantra-Textiles/v2/commit/804b49109c63901ce7aa2407f3245730cfdb6e2a))

# [13.179.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.178.1...v13.179.0) (2026-10-22)


### Bug Fixes

* **production-runs:** an intermediate stage completes without minting a product or banking stock ([#2438](https://github.com/Jaal-Yantra-Textiles/v2/issues/2438)) ([b42fd9e](https://github.com/Jaal-Yantra-Textiles/v2/commit/b42fd9e74b77202d456aa53a1c0f393f8906ad1a))
* **storefront:** product-page story names each fabric's supplier, refreshes, and stops flagging an empty email ([#2442](https://github.com/Jaal-Yantra-Textiles/v2/issues/2442)) ([#2443](https://github.com/Jaal-Yantra-Textiles/v2/issues/2443)) ([d9fbd0d](https://github.com/Jaal-Yantra-Textiles/v2/commit/d9fbd0d02ba9208abf2f134314e7250eb12be307)), closes [#2437](https://github.com/Jaal-Yantra-Textiles/v2/issues/2437)
* **partner-ui:** run completion is three steps on a phone and no longer bleeds off the screen ([#2440](https://github.com/Jaal-Yantra-Textiles/v2/issues/2440)) ([#2441](https://github.com/Jaal-Yantra-Textiles/v2/issues/2441)) ([3d24aba](https://github.com/Jaal-Yantra-Textiles/v2/commit/3d24aba729ee05046eddbee5f048a106e399ecd0))


### Features

* **storefront:** opt-in public page per partner — what they make, pieces made, team roles, measured energy ([#2444](https://github.com/Jaal-Yantra-Textiles/v2/issues/2444)) ([#2445](https://github.com/Jaal-Yantra-Textiles/v2/issues/2445)) ([b264ca2](https://github.com/Jaal-Yantra-Textiles/v2/commit/b264ca20c0e92559af1650707299c0cee875d6c6)), closes [#697](https://github.com/Jaal-Yantra-Textiles/v2/issues/697)
* **storefront:** product page shows each piece's measured energy, water and gas ([#2448](https://github.com/Jaal-Yantra-Textiles/v2/issues/2448)) ([d4fde05](https://github.com/Jaal-Yantra-Textiles/v2/commit/d4fde05333c988537f63b0045a4acac325615afc)), closes [#2437](https://github.com/Jaal-Yantra-Textiles/v2/issues/2437)
* **storefront:** production-story teaser on the product page; full story by email ([#2437](https://github.com/Jaal-Yantra-Textiles/v2/issues/2437)) ([3692e01](https://github.com/Jaal-Yantra-Textiles/v2/commit/3692e016c533fb970880e72dd290062614059a51))

## [13.178.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.178.0...v13.178.1) (2026-10-19)


### Bug Fixes

* **payouts:** a priced run whose payout draft is refused raises an admin alert ([#2433](https://github.com/Jaal-Yantra-Textiles/v2/issues/2433)) ([#2434](https://github.com/Jaal-Yantra-Textiles/v2/issues/2434)) ([28c9b8b](https://github.com/Jaal-Yantra-Textiles/v2/commit/28c9b8bff279aa7bbb23529fefe06329fd9bd831)), closes [#2202](https://github.com/Jaal-Yantra-Textiles/v2/issues/2202)
* **investors:** reset link goes to the investor app; investor preflights stop failing on a newline in PARTNER_CORS ([#2435](https://github.com/Jaal-Yantra-Textiles/v2/issues/2435)) ([db51e29](https://github.com/Jaal-Yantra-Textiles/v2/commit/db51e2911f7a384b0ca9a3625292a1f1cbd1843e))

# [13.178.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.177.1...v13.178.0) (2026-10-18)


### Bug Fixes

* **work-orders:** a new batch gets its own work order, joining is opt-in ([#2401](https://github.com/Jaal-Yantra-Textiles/v2/issues/2401)) ([#2427](https://github.com/Jaal-Yantra-Textiles/v2/issues/2427)) ([16b2c1d](https://github.com/Jaal-Yantra-Textiles/v2/commit/16b2c1d19f9b7977fed9bd2e84b52cbe76e07826)), closes [#132](https://github.com/Jaal-Yantra-Textiles/v2/issues/132) [#128](https://github.com/Jaal-Yantra-Textiles/v2/issues/128) [#128](https://github.com/Jaal-Yantra-Textiles/v2/issues/128) [#2425](https://github.com/Jaal-Yantra-Textiles/v2/issues/2425) [#2425](https://github.com/Jaal-Yantra-Textiles/v2/issues/2425)
* **partners:** hide a re-dispatched run's cancelled steps; complete form offers only the run's allotted materials ([#2429](https://github.com/Jaal-Yantra-Textiles/v2/issues/2429)) ([3f073d8](https://github.com/Jaal-Yantra-Textiles/v2/commit/3f073d8301a4b020704d3445502cdb078d540646))
* **dtdc:** keep the shipment description under DTDC's 250-character limit ([#2421](https://github.com/Jaal-Yantra-Textiles/v2/issues/2421)) ([be0ad33](https://github.com/Jaal-Yantra-Textiles/v2/commit/be0ad33e705e71b2c3df70cd81cc6d4aec9758a7)), closes [#2420](https://github.com/Jaal-Yantra-Textiles/v2/issues/2420)
* **dtdc-plugin:** name the pickup hub, book one box, cap the description (0.3.1) ([#2423](https://github.com/Jaal-Yantra-Textiles/v2/issues/2423)) ([24a6a50](https://github.com/Jaal-Yantra-Textiles/v2/commit/24a6a50fc8fa1b3b7f67bae038293ec1e44f345b)), closes [#2421](https://github.com/Jaal-Yantra-Textiles/v2/issues/2421)
* **partners:** payment-collection routes check the partner owns the order ([#2428](https://github.com/Jaal-Yantra-Textiles/v2/issues/2428)) ([463bc4b](https://github.com/Jaal-Yantra-Textiles/v2/commit/463bc4b0c49ceedc1d0de71b391f4a203679df9c))
* **dtdc:** run plugin 0.3.0 in prod so a chosen service type reaches DTDC ([#2420](https://github.com/Jaal-Yantra-Textiles/v2/issues/2420)) ([3ad78a5](https://github.com/Jaal-Yantra-Textiles/v2/commit/3ad78a5d196a02ed2fc3257b797a1a732b5c7d8e)), closes [#1835](https://github.com/Jaal-Yantra-Textiles/v2/issues/1835)
* **dtdc:** run plugin 0.3.1 in prod (pickup hub, one box) ([#2424](https://github.com/Jaal-Yantra-Textiles/v2/issues/2424)) ([a7f1247](https://github.com/Jaal-Yantra-Textiles/v2/commit/a7f1247fcf1b67571d249ebff4a53ec757390a6e)), closes [#2423](https://github.com/Jaal-Yantra-Textiles/v2/issues/2423)


### Features

* **inventory-orders:** attach a waybill booked outside the system ([#2425](https://github.com/Jaal-Yantra-Textiles/v2/issues/2425)) ([362fcf2](https://github.com/Jaal-Yantra-Textiles/v2/commit/362fcf2ef0b67ac7fb9a75b685d3ac052cce3cdb))
* **partners:** hide cancelled runs, designs and work orders unless the partner asks ([#2430](https://github.com/Jaal-Yantra-Textiles/v2/issues/2430)) ([b62ba2e](https://github.com/Jaal-Yantra-Textiles/v2/commit/b62ba2e5e14231b170bfe8505b80872c489d4839))

## [13.177.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.177.0...v13.177.1) (2026-10-13)


### Bug Fixes

* **inventory-orders:** send the ship-from address on inventory shipments ([#2419](https://github.com/Jaal-Yantra-Textiles/v2/issues/2419)) ([12c1d67](https://github.com/Jaal-Yantra-Textiles/v2/commit/12c1d6796ea3e492acb2fd2aa2412d7ae6e2e9d5))

# [13.177.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.176.0...v13.177.0) (2026-10-13)


### Bug Fixes

* **tax:** 5% at exactly ₹2,500 and for fabric; add set_stock_location_sales_channels ([#2399](https://github.com/Jaal-Yantra-Textiles/v2/issues/2399)) ([bee88ff](https://github.com/Jaal-Yantra-Textiles/v2/commit/bee88ff815535e597fd26c6d793ed5018fc820af))
* **partners:** admin sets a storefront's theme; update_partner forwards country/currency ([#2396](https://github.com/Jaal-Yantra-Textiles/v2/issues/2396)) ([35e7112](https://github.com/Jaal-Yantra-Textiles/v2/commit/35e711235921713835704b3c8ac5ad2df8b540bf)), closes [#2061](https://github.com/Jaal-Yantra-Textiles/v2/issues/2061) [#2061](https://github.com/Jaal-Yantra-Textiles/v2/issues/2061)
* **consumption:** committed material comes off our stock automatically ([#2406](https://github.com/Jaal-Yantra-Textiles/v2/issues/2406)) ([#2407](https://github.com/Jaal-Yantra-Textiles/v2/issues/2407)) ([25ab173](https://github.com/Jaal-Yantra-Textiles/v2/commit/25ab173629663666b29f64f7af61ace45fd821f7))
* **partner-android:** complete-run form scrolls and keeps the keyboard off the material boxes ([#2416](https://github.com/Jaal-Yantra-Textiles/v2/issues/2416)) ([d275020](https://github.com/Jaal-Yantra-Textiles/v2/commit/d275020556f4a0cc54fc97ed5375ce858798b8f4))
* **storefront:** publish the Vercel TXT with platform Cloudflare creds, never overwrite a sibling; verify-domain + hourly job ([#2395](https://github.com/Jaal-Yantra-Textiles/v2/issues/2395)) ([46a1f36](https://github.com/Jaal-Yantra-Textiles/v2/commit/46a1f36339f2ab491f1dab96e1eca1ecfe6998e2))
* **production-runs:** run completion no longer duplicates variants or consumption logs, and moves stock ([#2401](https://github.com/Jaal-Yantra-Textiles/v2/issues/2401) follow-up) ([#2417](https://github.com/Jaal-Yantra-Textiles/v2/issues/2417)) ([57955ef](https://github.com/Jaal-Yantra-Textiles/v2/commit/57955ef1c4097e9f3d5c137d2287ec1a6af113e7)), closes [#1857](https://github.com/Jaal-Yantra-Textiles/v2/issues/1857)
* **consumption:** the "material stock" run note was never written ([#2406](https://github.com/Jaal-Yantra-Textiles/v2/issues/2406)) ([#2408](https://github.com/Jaal-Yantra-Textiles/v2/issues/2408)) ([7630967](https://github.com/Jaal-Yantra-Textiles/v2/commit/7630967dc23d3e4ac39da26840333332fe3208df))
* **production-runs:** the reminder-cap retry no longer says "re-sent" ([#2390](https://github.com/Jaal-Yantra-Textiles/v2/issues/2390)) ([b0b9930](https://github.com/Jaal-Yantra-Textiles/v2/commit/b0b9930de8efed3a0a88e4ca5d94fc6428427a07))


### Features

* **production-runs:** an offline sale moves stock ([#2401](https://github.com/Jaal-Yantra-Textiles/v2/issues/2401)) ([#2412](https://github.com/Jaal-Yantra-Textiles/v2/issues/2412)) ([b8b5c5f](https://github.com/Jaal-Yantra-Textiles/v2/commit/b8b5c5f86a363c4bccbea87e0f2140e0186ddd9b))
* **quotes:** balance released on sample approval; INR balance over PayU ([#2393](https://github.com/Jaal-Yantra-Textiles/v2/issues/2393)) ([867dc48](https://github.com/Jaal-Yantra-Textiles/v2/commit/867dc486e917b0aeb5f1e88910b15e269cc5c7a6)), closes [#1451](https://github.com/Jaal-Yantra-Textiles/v2/issues/1451)
* **inventory-orders:** cancel a supplier shipment's AWB from admin and MCP ([#2392](https://github.com/Jaal-Yantra-Textiles/v2/issues/2392)) ([9367400](https://github.com/Jaal-Yantra-Textiles/v2/commit/9367400c55b40b7da34831065a08af1fa8727c3f))
* **partner-android:** Designs tab ([#2402](https://github.com/Jaal-Yantra-Textiles/v2/issues/2402)) ([#2414](https://github.com/Jaal-Yantra-Textiles/v2/issues/2414)) ([ef4c91c](https://github.com/Jaal-Yantra-Textiles/v2/commit/ef4c91cab248b7c090d23d199ce192a21480f6dc))
* **partner-ios:** Designs tab + multi-board moodboards ([#2402](https://github.com/Jaal-Yantra-Textiles/v2/issues/2402)) ([#2413](https://github.com/Jaal-Yantra-Textiles/v2/issues/2413)) ([264c15f](https://github.com/Jaal-Yantra-Textiles/v2/commit/264c15fc6a51471a042015a8331c2ecabeb52acb)), closes [#2017](https://github.com/Jaal-Yantra-Textiles/v2/issues/2017) [#2409](https://github.com/Jaal-Yantra-Textiles/v2/issues/2409)
* **production-runs:** profit share on partner runs made with our material ([#2322](https://github.com/Jaal-Yantra-Textiles/v2/issues/2322)) ([#2400](https://github.com/Jaal-Yantra-Textiles/v2/issues/2400)) ([4eb1efe](https://github.com/Jaal-Yantra-Textiles/v2/commit/4eb1efe66e2688fc61530a3d3d3a89a1ca1c5960))
* **ios:** profit share sheet on the run ([#2401](https://github.com/Jaal-Yantra-Textiles/v2/issues/2401)) ([#2409](https://github.com/Jaal-Yantra-Textiles/v2/issues/2409)) ([1114549](https://github.com/Jaal-Yantra-Textiles/v2/commit/1114549ca7e7478dd276a0dbd8b5734f03d58094)), closes [#2322](https://github.com/Jaal-Yantra-Textiles/v2/issues/2322)
* **android:** profit share sheet on the run ([#2401](https://github.com/Jaal-Yantra-Textiles/v2/issues/2401)) ([#2410](https://github.com/Jaal-Yantra-Textiles/v2/issues/2410)) ([1182928](https://github.com/Jaal-Yantra-Textiles/v2/commit/1182928e54379602412d6605514f1b04e284e65a))
* **partner-ui:** profit share sheet on the run ([#2401](https://github.com/Jaal-Yantra-Textiles/v2/issues/2401)) ([#2411](https://github.com/Jaal-Yantra-Textiles/v2/issues/2411)) ([6544daa](https://github.com/Jaal-Yantra-Textiles/v2/commit/6544daac3009d13b730b958a6898b9d51ae1991b))
* **quotes:** sample approval and "balance due" in the admin and partner UIs ([#2394](https://github.com/Jaal-Yantra-Textiles/v2/issues/2394)) ([c6104a3](https://github.com/Jaal-Yantra-Textiles/v2/commit/c6104a3a345ba8327f85460f0cd50150bd59aa76))
* **mcp:** set_sales_channel_products — sell one product on a second store ([#2397](https://github.com/Jaal-Yantra-Textiles/v2/issues/2397)) ([ed956e8](https://github.com/Jaal-Yantra-Textiles/v2/commit/ed956e81d6c12b9a1cfd71a008200841fadbbdb2))
* **mcp:** update_product can replace a product's images ([#2398](https://github.com/Jaal-Yantra-Textiles/v2/issues/2398)) ([96510af](https://github.com/Jaal-Yantra-Textiles/v2/commit/96510af71a28fd4722b46470e09824a44de0fe76))

# [13.176.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.175.0...v13.176.0) (2026-10-08)


### Features

* **inbound-email:** a supplier's order update is logged on the inventory order ([#2389](https://github.com/Jaal-Yantra-Textiles/v2/issues/2389)) ([99c6769](https://github.com/Jaal-Yantra-Textiles/v2/commit/99c6769b8e3150eecb2305230ef87c5ecb9559f2))
* **partners:** create a partner with no login — no admin, no email ([#2386](https://github.com/Jaal-Yantra-Textiles/v2/issues/2386)) ([#2387](https://github.com/Jaal-Yantra-Textiles/v2/issues/2387)) ([2ee2c20](https://github.com/Jaal-Yantra-Textiles/v2/commit/2ee2c2086b719af2640f7be41272cabd231eb0dd))

# [13.175.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.174.1...v13.175.0) (2026-10-08)


### Bug Fixes

* **inventory-orders:** a dispatch must not land in partner_delivered_lines ([#2289](https://github.com/Jaal-Yantra-Textiles/v2/issues/2289) S1 hotfix) ([#2370](https://github.com/Jaal-Yantra-Textiles/v2/issues/2370)) ([6419e64](https://github.com/Jaal-Yantra-Textiles/v2/commit/6419e647af28712f0b0804a2290426951da8cde1)), closes [#2369](https://github.com/Jaal-Yantra-Textiles/v2/issues/2369) [#2369](https://github.com/Jaal-Yantra-Textiles/v2/issues/2369)
* **assistant:** keep the chat stream alive past the load balancer's 60 s idle cut ([#2385](https://github.com/Jaal-Yantra-Textiles/v2/issues/2385)) ([f0582b1](https://github.com/Jaal-Yantra-Textiles/v2/commit/f0582b102f1674d42e7946fa2cacf8998888e0f5))


### Features

* **persons:** a Newsletter switch on the person page ([#2381](https://github.com/Jaal-Yantra-Textiles/v2/issues/2381)) ([f03d756](https://github.com/Jaal-Yantra-Textiles/v2/commit/f03d7560ad3fea011919ac36418395beabc0f804))
* **inventory-orders:** a supplier's Complete records a dispatch; only the receiver's count posts stock ([#2289](https://github.com/Jaal-Yantra-Textiles/v2/issues/2289) S1) ([#2369](https://github.com/Jaal-Yantra-Textiles/v2/issues/2369)) ([209cbf2](https://github.com/Jaal-Yantra-Textiles/v2/commit/209cbf2ed868976f1eea2f8bee2f8c94ac6a7cab))
* **blog:** a test send can go to a real reader by hand (person_id) ([#2382](https://github.com/Jaal-Yantra-Textiles/v2/issues/2382)) ([29aebff](https://github.com/Jaal-Yantra-Textiles/v2/commit/29aebffe3de08597e42b128dc0d8692f49f2ac61))
* **inbox:** admin Inbox — folders, list, reading pane, hand an email to the assistant ([#2377](https://github.com/Jaal-Yantra-Textiles/v2/issues/2377) S2) ([#2380](https://github.com/Jaal-Yantra-Textiles/v2/issues/2380)) ([276e8fd](https://github.com/Jaal-Yantra-Textiles/v2/commit/276e8fd665eb5fa5c726ef6cadc8c0fe048b7b26))
* **production-runs:** pause the daily partner reminders on one run ([#2384](https://github.com/Jaal-Yantra-Textiles/v2/issues/2384)) ([352c38d](https://github.com/Jaal-Yantra-Textiles/v2/commit/352c38d0d6178744741e500b11ccf8288e525cf5))
* **inbox:** poll every IMAP mailbox every 5 minutes; drop the listener that never ran ([#2377](https://github.com/Jaal-Yantra-Textiles/v2/issues/2377) S1) ([#2378](https://github.com/Jaal-Yantra-Textiles/v2/issues/2378)) ([6cd6d43](https://github.com/Jaal-Yantra-Textiles/v2/commit/6cd6d43e2062b3a872b1fd4b5e97724a37c97aa4))
* **inventory-orders:** record short deliveries; admin task; supplier sees the short count ([#2289](https://github.com/Jaal-Yantra-Textiles/v2/issues/2289) S3) ([#2372](https://github.com/Jaal-Yantra-Textiles/v2/issues/2372)) ([aedcc30](https://github.com/Jaal-Yantra-Textiles/v2/commit/aedcc3000a2b06aef10dfc3d8bea0ead96835791))
* **inventory-orders:** remind a receiving partner to count a delivery after 3 days ([#2289](https://github.com/Jaal-Yantra-Textiles/v2/issues/2289) S4) ([#2373](https://github.com/Jaal-Yantra-Textiles/v2/issues/2373)) ([b6842b6](https://github.com/Jaal-Yantra-Textiles/v2/commit/b6842b687a7cd7d24a0197b2144173ee3945715e))
* **inbox:** the assistant reads an email and records the inventory order it became ([#2377](https://github.com/Jaal-Yantra-Textiles/v2/issues/2377) S3) ([#2379](https://github.com/Jaal-Yantra-Textiles/v2/issues/2379)) ([889b8d4](https://github.com/Jaal-Yantra-Textiles/v2/commit/889b8d40f0f2b125181032948bf82e064fad5464))
* **partner-android:** zoomable full-screen photos; upload from the camera ([#2376](https://github.com/Jaal-Yantra-Textiles/v2/issues/2376)) ([ba5da8f](https://github.com/Jaal-Yantra-Textiles/v2/commit/ba5da8fa897e67d3c5134f9c0da370152bfb5826))

## [13.174.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.174.0...v13.174.1) (2026-10-08)


### Bug Fixes

* **partner-ui:** Paid payouts show under Payments received ([#2367](https://github.com/Jaal-Yantra-Textiles/v2/issues/2367)) ([60dd72c](https://github.com/Jaal-Yantra-Textiles/v2/commit/60dd72c451b61b4eda494d2c1a682b9b36708e42)), closes [#1636](https://github.com/Jaal-Yantra-Textiles/v2/issues/1636) [#2366](https://github.com/Jaal-Yantra-Textiles/v2/issues/2366)
* **kit:** untag every suppressed address on the tag, not just this audience's ([#2368](https://github.com/Jaal-Yantra-Textiles/v2/issues/2368)) ([dd61772](https://github.com/Jaal-Yantra-Textiles/v2/commit/dd617726c6880686f752740622933d4d08f75aa8))

# [13.174.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.173.0...v13.174.0) (2026-10-07)


### Bug Fixes

* **produce:** dispatch with templates no longer mints per-run orders before collation ([#2365](https://github.com/Jaal-Yantra-Textiles/v2/issues/2365)) ([07a5a2f](https://github.com/Jaal-Yantra-Textiles/v2/commit/07a5a2fc190d4a20a4c1da8f5771f2380280a2f7)), closes [#2313](https://github.com/Jaal-Yantra-Textiles/v2/issues/2313) [#2306](https://github.com/Jaal-Yantra-Textiles/v2/issues/2306) [pre-#2313](https://github.com/pre-/issues/2313)


### Features

* **partner-android:** moodboards from board rows + Play Store release pipeline ([#2356](https://github.com/Jaal-Yantra-Textiles/v2/issues/2356)) ([cf1d6cb](https://github.com/Jaal-Yantra-Textiles/v2/commit/cf1d6cb9968c9257461dabc82abdabd7ea2bb09a)), closes [#2017](https://github.com/Jaal-Yantra-Textiles/v2/issues/2017)
* **partner-ui:** multi-design orders — at-a-glance panel, all-designs actions, payment after completion ([#2363](https://github.com/Jaal-Yantra-Textiles/v2/issues/2363)) ([bd83c15](https://github.com/Jaal-Yantra-Textiles/v2/commit/bd83c15be9dd38e6ce172d9cf2ba31b30be07c41))
* **partner-android:** multi-design orders, payments, loading states, B&W ([#2357](https://github.com/Jaal-Yantra-Textiles/v2/issues/2357)) ([#2362](https://github.com/Jaal-Yantra-Textiles/v2/issues/2362)) ([f48ce80](https://github.com/Jaal-Yantra-Textiles/v2/commit/f48ce80e855bad21210b60601223085cfec81448))
* **partner-android:** readable notes, order filters + ongoing cards, B&W theme, keyboard-safe login ([#2357](https://github.com/Jaal-Yantra-Textiles/v2/issues/2357)) ([#2361](https://github.com/Jaal-Yantra-Textiles/v2/issues/2361)) ([bf6b356](https://github.com/Jaal-Yantra-Textiles/v2/commit/bf6b3569fa4f2410f1c49fca4d040a6ab68574c3))

# [13.173.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.172.0...v13.173.0) (2026-10-06)


### Bug Fixes

* **whatsapp:** one WhatsApp number belongs to one partner ([#2350](https://github.com/Jaal-Yantra-Textiles/v2/issues/2350)) ([#2353](https://github.com/Jaal-Yantra-Textiles/v2/issues/2353)) ([d31b92b](https://github.com/Jaal-Yantra-Textiles/v2/commit/d31b92b261581ca3e69a91fe545023b102966bd9))


### Features

* **blog-email:** product cards + frame-matched templates in the Email tab ([#2349](https://github.com/Jaal-Yantra-Textiles/v2/issues/2349) S4) ([#2355](https://github.com/Jaal-Yantra-Textiles/v2/issues/2355)) ([8ef60aa](https://github.com/Jaal-Yantra-Textiles/v2/commit/8ef60aa9267ed57b0500dd4fd1f828f0d4fa65e0))

# [13.172.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.171.0...v13.172.0) (2026-10-06)


### Bug Fixes

* **storefront:** default website pages speak as the partner's store ([#2346](https://github.com/Jaal-Yantra-Textiles/v2/issues/2346)) ([a93b05e](https://github.com/Jaal-Yantra-Textiles/v2/commit/a93b05e9cfc056fff2b3d592f8c87e499910ac5f))
* **inventory-orders:** when the 23-day wait runs out, keep the partner and tell a person ([#2347](https://github.com/Jaal-Yantra-Textiles/v2/issues/2347)) ([a367e39](https://github.com/Jaal-Yantra-Textiles/v2/commit/a367e39f155c6b924dace3ec11f72263ae52999e))


### Features

* **production-runs:** a run can wait on another run after approval, across parents ([#2306](https://github.com/Jaal-Yantra-Textiles/v2/issues/2306)) ([#2343](https://github.com/Jaal-Yantra-Textiles/v2/issues/2343)) ([ab34ac2](https://github.com/Jaal-Yantra-Textiles/v2/commit/ab34ac29c2f7e122931cef83402ab764fdfc6e66))
* **blog-email:** Email tab with the React Email editor + starter templates ([#2349](https://github.com/Jaal-Yantra-Textiles/v2/issues/2349)) ([#2351](https://github.com/Jaal-Yantra-Textiles/v2/issues/2351)) ([3702fbb](https://github.com/Jaal-Yantra-Textiles/v2/commit/3702fbb3d2d175c751f50d486b1c403317eb2e26)), closes [#33348](https://github.com/Jaal-Yantra-Textiles/v2/issues/33348)

# [13.171.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.170.0...v13.171.0) (2026-10-05)


### Bug Fixes

* **partner-ui:** inventory kits land on the right variant and can be edited ([#2339](https://github.com/Jaal-Yantra-Textiles/v2/issues/2339)) ([643fdf1](https://github.com/Jaal-Yantra-Textiles/v2/commit/643fdf1354d2ab0a24b3d2d1128e03768592635b))


### Features

* **mcp:** book inventory-order couriers; keep group_id on new raw materials ([#2338](https://github.com/Jaal-Yantra-Textiles/v2/issues/2338)) ([042135d](https://github.com/Jaal-Yantra-Textiles/v2/commit/042135ddd74bc8e475b5c1777b3e14090d70584b)), closes [#817](https://github.com/Jaal-Yantra-Textiles/v2/issues/817)

# [13.170.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.169.0...v13.170.0) (2026-10-05)


### Bug Fixes

* **production-runs:** admin complete works on a run that was only accepted ([#2336](https://github.com/Jaal-Yantra-Textiles/v2/issues/2336)) ([c002a36](https://github.com/Jaal-Yantra-Textiles/v2/commit/c002a36fa09d572dc0d6e1a0efe3b513f5e4a71f))
* **partner-ui:** keep partners signed in past the 1-day token ([#2334](https://github.com/Jaal-Yantra-Textiles/v2/issues/2334)) ([2916d7a](https://github.com/Jaal-Yantra-Textiles/v2/commit/2916d7a6632df28c4b65c9748af6a38a7882bc9e)), closes [#2329](https://github.com/Jaal-Yantra-Textiles/v2/issues/2329)
* **#2324:** the repair job ends a partner workflow only when the GOODS finished ([#2335](https://github.com/Jaal-Yantra-Textiles/v2/issues/2335)) ([a1266a3](https://github.com/Jaal-Yantra-Textiles/v2/commit/a1266a39b2cc99bacbfd042ee16925689e50054c)), closes [#2324](https://github.com/Jaal-Yantra-Textiles/v2/issues/2324)


### Features

* **partner-android:** stay signed in; run cost preview; inventory fixes; carrier shipments ([#2331](https://github.com/Jaal-Yantra-Textiles/v2/issues/2331)) ([902a916](https://github.com/Jaal-Yantra-Textiles/v2/commit/902a91622ce27347b54d95b630ece446cb4e50fc))
* **inventory-orders:** tell the partner on WhatsApp, item by item, when an order is sent ([#2337](https://github.com/Jaal-Yantra-Textiles/v2/issues/2337)) ([4383134](https://github.com/Jaal-Yantra-Textiles/v2/commit/43831348f532843fa04f8abc850f9e55283101d0))

# [13.169.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.168.1...v13.169.0) (2026-10-04)


### Bug Fixes

* **#2328:** design-order conversion captures the GST-inclusive total ([#2333](https://github.com/Jaal-Yantra-Textiles/v2/issues/2333)) ([752ac0f](https://github.com/Jaal-Yantra-Textiles/v2/commit/752ac0fc60bde2be397e53ae2c031c80dacbd2bb)), closes [#2328](https://github.com/Jaal-Yantra-Textiles/v2/issues/2328) [#124](https://github.com/Jaal-Yantra-Textiles/v2/issues/124) [#123](https://github.com/Jaal-Yantra-Textiles/v2/issues/123)
* **#2324:** send-to-partner timeout no longer un-links a finished inventory order ([#2330](https://github.com/Jaal-Yantra-Textiles/v2/issues/2330)) ([035b5db](https://github.com/Jaal-Yantra-Textiles/v2/commit/035b5db9f8b2952c7897c6132bdded2a46bebe48)), closes [#2324](https://github.com/Jaal-Yantra-Textiles/v2/issues/2324)


### Features

* **partners:** POST /partners/auth/refresh renews a partner session from an expired token ([#2329](https://github.com/Jaal-Yantra-Textiles/v2/issues/2329)) ([22f2914](https://github.com/Jaal-Yantra-Textiles/v2/commit/22f29142a3dfe4b7e270ec258a03f73cc764da96))

## [13.168.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.168.0...v13.168.1) (2026-10-04)


### Bug Fixes

* **#2326:** run completion reuses the shared Size option instead of re-creating it ([#2327](https://github.com/Jaal-Yantra-Textiles/v2/issues/2327)) ([7fcec3b](https://github.com/Jaal-Yantra-Textiles/v2/commit/7fcec3baf4f5c6ee7d95873084e4a0f870823d9d)), closes [#2326](https://github.com/Jaal-Yantra-Textiles/v2/issues/2326)

# [13.168.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.167.0...v13.168.0) (2026-10-03)


### Bug Fixes

* **design orders:** a partner's work order on the design is not the customer's purchase ([#2323](https://github.com/Jaal-Yantra-Textiles/v2/issues/2323)) ([60cec78](https://github.com/Jaal-Yantra-Textiles/v2/commit/60cec783d63c82cc9692cab259fd13be891ee40d)), closes [#2306](https://github.com/Jaal-Yantra-Textiles/v2/issues/2306) [#119](https://github.com/Jaal-Yantra-Textiles/v2/issues/119) [#119](https://github.com/Jaal-Yantra-Textiles/v2/issues/119)


### Features

* **#2320:** partner admins log in with phone number + PIN (web, Android, iOS) ([#2321](https://github.com/Jaal-Yantra-Textiles/v2/issues/2321)) ([b162c05](https://github.com/Jaal-Yantra-Textiles/v2/commit/b162c05e326ebcd2bd44104dddcf61e08fa1bbe1)), closes [#2320](https://github.com/Jaal-Yantra-Textiles/v2/issues/2320) [#2320](https://github.com/Jaal-Yantra-Textiles/v2/issues/2320) [#2320](https://github.com/Jaal-Yantra-Textiles/v2/issues/2320) [#2320](https://github.com/Jaal-Yantra-Textiles/v2/issues/2320) [#2320](https://github.com/Jaal-Yantra-Textiles/v2/issues/2320)

# [13.167.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.166.0...v13.167.0) (2026-10-01)


### Features

* **#2306 S3:** a work order waits for a partner — no more superseded orders ([#2313](https://github.com/Jaal-Yantra-Textiles/v2/issues/2313)) ([ad42f80](https://github.com/Jaal-Yantra-Textiles/v2/commit/ad42f80896f3eae2afe9307729f911be001585b2)), closes [#2306](https://github.com/Jaal-Yantra-Textiles/v2/issues/2306)
* **#2315:** design fabric in fractional metres; agent can change and remove a design's fabric ([#2317](https://github.com/Jaal-Yantra-Textiles/v2/issues/2317)) ([6f74815](https://github.com/Jaal-Yantra-Textiles/v2/commit/6f74815641edab83af0b39568b4ec59ad4780065)), closes [#2315](https://github.com/Jaal-Yantra-Textiles/v2/issues/2315) [#1548](https://github.com/Jaal-Yantra-Textiles/v2/issues/1548)
* **#2315:** supplier payment terms — an inventory order can be paid in advance ([#2316](https://github.com/Jaal-Yantra-Textiles/v2/issues/2316)) ([65ed55f](https://github.com/Jaal-Yantra-Textiles/v2/commit/65ed55fb2a2b30906ea32194e02c8697f7909401)), closes [#2315](https://github.com/Jaal-Yantra-Textiles/v2/issues/2315) [#2315](https://github.com/Jaal-Yantra-Textiles/v2/issues/2315) [#2315](https://github.com/Jaal-Yantra-Textiles/v2/issues/2315) [#2315](https://github.com/Jaal-Yantra-Textiles/v2/issues/2315) [#2315](https://github.com/Jaal-Yantra-Textiles/v2/issues/2315)

# [13.166.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.165.0...v13.166.0) (2026-09-26)


### Bug Fixes

* **#2265 S3b:** a partner a run is moved away from loses its work order ([#2311](https://github.com/Jaal-Yantra-Textiles/v2/issues/2311)) ([08f095e](https://github.com/Jaal-Yantra-Textiles/v2/commit/08f095ecb86d00951b03def45bdf1e016dfaa1da)), closes [#2265](https://github.com/Jaal-Yantra-Textiles/v2/issues/2265)


### Features

* **#2306 S2:** approval prefills its stages from the design's partners ([#2312](https://github.com/Jaal-Yantra-Textiles/v2/issues/2312)) ([e1c237b](https://github.com/Jaal-Yantra-Textiles/v2/commit/e1c237be2188a912e25433b9e0cf3f61fab48fba)), closes [#2306](https://github.com/Jaal-Yantra-Textiles/v2/issues/2306)

# [13.165.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.164.0...v13.165.0) (2026-09-26)


### Features

* **#2306 S1:** a design's partner roster carries a production stage ([#2309](https://github.com/Jaal-Yantra-Textiles/v2/issues/2309)) ([ab8b5c4](https://github.com/Jaal-Yantra-Textiles/v2/commit/ab8b5c4e4fdff21ef0d312467f9c97fd77ea1185)), closes [#2306](https://github.com/Jaal-Yantra-Textiles/v2/issues/2306) [#2306](https://github.com/Jaal-Yantra-Textiles/v2/issues/2306)
* **payments:** bulk Approve All on the submissions table; list filters persist in the URL ([#2310](https://github.com/Jaal-Yantra-Textiles/v2/issues/2310)) ([0535f41](https://github.com/Jaal-Yantra-Textiles/v2/commit/0535f41c71195394de18374c719e45a08d6d1314))

# [13.164.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.163.0...v13.164.0) (2026-09-26)


### Bug Fixes

* **#2281:** a dispatched customer-order run gets a work-order ([#2282](https://github.com/Jaal-Yantra-Textiles/v2/issues/2282)) ([923aca3](https://github.com/Jaal-Yantra-Textiles/v2/commit/923aca31f155c258111c3de1e2d9ca70ee7ca31f)), closes [#2281](https://github.com/Jaal-Yantra-Textiles/v2/issues/2281) [#1126](https://github.com/Jaal-Yantra-Textiles/v2/issues/1126) [#101](https://github.com/Jaal-Yantra-Textiles/v2/issues/101)
* **mcp:** material-transfer and receive_inventory_order tools forward their body ([#2293](https://github.com/Jaal-Yantra-Textiles/v2/issues/2293)) ([2d960ad](https://github.com/Jaal-Yantra-Textiles/v2/commit/2d960adb773c5c76662227074d0db3f352769743)), closes [#2144](https://github.com/Jaal-Yantra-Textiles/v2/issues/2144) [#2271](https://github.com/Jaal-Yantra-Textiles/v2/issues/2271) [#2111](https://github.com/Jaal-Yantra-Textiles/v2/issues/2111) [#2292](https://github.com/Jaal-Yantra-Textiles/v2/issues/2292) [#2245](https://github.com/Jaal-Yantra-Textiles/v2/issues/2245)
* **#2144:** material-transfer receipt reports the right shortfall and keeps the creation note ([#2297](https://github.com/Jaal-Yantra-Textiles/v2/issues/2297)) ([b4bb976](https://github.com/Jaal-Yantra-Textiles/v2/commit/b4bb976c56c1c6575219d0ecd5cf468facc104a8)), closes [#2144](https://github.com/Jaal-Yantra-Textiles/v2/issues/2144) [#2271](https://github.com/Jaal-Yantra-Textiles/v2/issues/2271)
* **#2281:** the first run of a customer order gets its design↔partner link ([#2288](https://github.com/Jaal-Yantra-Textiles/v2/issues/2288)) ([b800f81](https://github.com/Jaal-Yantra-Textiles/v2/commit/b800f81b1951f4693865badfaa9af0f7a7ca4943)), closes [#2281](https://github.com/Jaal-Yantra-Textiles/v2/issues/2281) [#116](https://github.com/Jaal-Yantra-Textiles/v2/issues/116)
* two Medusa 2.21.1 regressions (null store collections/categories; duplicate inventory items) ([#2295](https://github.com/Jaal-Yantra-Textiles/v2/issues/2295)) ([4fe1d38](https://github.com/Jaal-Yantra-Textiles/v2/commit/4fe1d388d0560f440bdfbe90f051453b8f74dc0f)), closes [#2279](https://github.com/Jaal-Yantra-Textiles/v2/issues/2279) [#2293](https://github.com/Jaal-Yantra-Textiles/v2/issues/2293)


### Features

* **#2271:** a variant per size/colour made, stock per line; repair job; completion preview; fix updateInventoryLevels ([#2273](https://github.com/Jaal-Yantra-Textiles/v2/issues/2273)) ([8fa238c](https://github.com/Jaal-Yantra-Textiles/v2/commit/8fa238c92d1b7462bbb039d38722861385d2f35e)), closes [#2271](https://github.com/Jaal-Yantra-Textiles/v2/issues/2271) [#2053](https://github.com/Jaal-Yantra-Textiles/v2/issues/2053) [#2271](https://github.com/Jaal-Yantra-Textiles/v2/issues/2271)
* **#2264:** admin work-order reads from work_order, behind WORK_ORDER_READS (S2b) ([#2277](https://github.com/Jaal-Yantra-Textiles/v2/issues/2277)) ([35f073e](https://github.com/Jaal-Yantra-Textiles/v2/commit/35f073e287b46487c2b525c2caebf414f32cdfb9)), closes [#2264](https://github.com/Jaal-Yantra-Textiles/v2/issues/2264) [#2264](https://github.com/Jaal-Yantra-Textiles/v2/issues/2264) [#2264](https://github.com/Jaal-Yantra-Textiles/v2/issues/2264) [#2264](https://github.com/Jaal-Yantra-Textiles/v2/issues/2264) [#2264](https://github.com/Jaal-Yantra-Textiles/v2/issues/2264)
* **#2286:** audit-postings-at-source, a read-only report of goods stocked at the supplier ([#2290](https://github.com/Jaal-Yantra-Textiles/v2/issues/2290)) ([5eeb123](https://github.com/Jaal-Yantra-Textiles/v2/commit/5eeb12346764832757b229b183183f48eb9c8e78)), closes [#2286](https://github.com/Jaal-Yantra-Textiles/v2/issues/2286) [#2287](https://github.com/Jaal-Yantra-Textiles/v2/issues/2287)
* **ops:** close inventory orders already on the books as Delivered — no stock, no partner message ([#2308](https://github.com/Jaal-Yantra-Textiles/v2/issues/2308)) ([0030812](https://github.com/Jaal-Yantra-Textiles/v2/commit/003081264b6d52e71b7be9bc9d34610c46edfbb1))
* native partner apps (iOS + Android) — push, goods receipt, incoming deliveries, Luna ([#2245](https://github.com/Jaal-Yantra-Textiles/v2/issues/2245)) ([97b37c8](https://github.com/Jaal-Yantra-Textiles/v2/commit/97b37c83636ac13b4c15b4eb7d8d0b4e40c93821)), closes [#1271](https://github.com/Jaal-Yantra-Textiles/v2/issues/1271) [#1339](https://github.com/Jaal-Yantra-Textiles/v2/issues/1339) [#1737](https://github.com/Jaal-Yantra-Textiles/v2/issues/1737) [#1271](https://github.com/Jaal-Yantra-Textiles/v2/issues/1271) [#2286](https://github.com/Jaal-Yantra-Textiles/v2/issues/2286) [#2286](https://github.com/Jaal-Yantra-Textiles/v2/issues/2286) [#2287](https://github.com/Jaal-Yantra-Textiles/v2/issues/2287)
* **#2264:** partner work-order reads from work_order, behind WORK_ORDER_READS ([#2276](https://github.com/Jaal-Yantra-Textiles/v2/issues/2276)) ([5312050](https://github.com/Jaal-Yantra-Textiles/v2/commit/53120508053ac42f27f7400f30eb90c407944f69)), closes [#2264](https://github.com/Jaal-Yantra-Textiles/v2/issues/2264) [#2264](https://github.com/Jaal-Yantra-Textiles/v2/issues/2264) [#2261](https://github.com/Jaal-Yantra-Textiles/v2/issues/2261) [#2030](https://github.com/Jaal-Yantra-Textiles/v2/issues/2030)
* **#2286:** receiving partners confirm deliveries and see their stock; goods land at the destination ([#2287](https://github.com/Jaal-Yantra-Textiles/v2/issues/2287)) ([ad98d5a](https://github.com/Jaal-Yantra-Textiles/v2/commit/ad98d5a071ee9143c3ba3e1376bd6ccea93ec20f)), closes [#2286](https://github.com/Jaal-Yantra-Textiles/v2/issues/2286) [#2286](https://github.com/Jaal-Yantra-Textiles/v2/issues/2286) [#2053](https://github.com/Jaal-Yantra-Textiles/v2/issues/2053) [#2286](https://github.com/Jaal-Yantra-Textiles/v2/issues/2286) [#2286](https://github.com/Jaal-Yantra-Textiles/v2/issues/2286)
* **#2271:** runs plan and confirm output per size/colour; produced means good pieces ([#2272](https://github.com/Jaal-Yantra-Textiles/v2/issues/2272)) ([3b07ee6](https://github.com/Jaal-Yantra-Textiles/v2/commit/3b07ee6e9faec1d6c9369cc2dabdc23813f5c3c2)), closes [#2271](https://github.com/Jaal-Yantra-Textiles/v2/issues/2271) [#2271](https://github.com/Jaal-Yantra-Textiles/v2/issues/2271) [#2094](https://github.com/Jaal-Yantra-Textiles/v2/issues/2094) [#2271](https://github.com/Jaal-Yantra-Textiles/v2/issues/2271) [#2271](https://github.com/Jaal-Yantra-Textiles/v2/issues/2271) [#2271](https://github.com/Jaal-Yantra-Textiles/v2/issues/2271)
* **#2264:** S2c, work-order back-pointers read work_order's own links ([#2285](https://github.com/Jaal-Yantra-Textiles/v2/issues/2285)) ([f340e0c](https://github.com/Jaal-Yantra-Textiles/v2/commit/f340e0c4959e01a9a0b469a12d4f8ed2207ea8c2)), closes [#2264](https://github.com/Jaal-Yantra-Textiles/v2/issues/2264)
* **#2265:** S3a, partner retail order actions refuse work orders ([#2294](https://github.com/Jaal-Yantra-Textiles/v2/issues/2294)) ([21d8bf5](https://github.com/Jaal-Yantra-Textiles/v2/commit/21d8bf5a6590a3606740938a49448059c23ed145)), closes [#2265](https://github.com/Jaal-Yantra-Textiles/v2/issues/2265)

# [13.163.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.162.1...v13.163.0) (2026-09-24)


### Features

* **work-orders:** shadow-write the mirror into work_order; backfill + parity jobs ([#2263](https://github.com/Jaal-Yantra-Textiles/v2/issues/2263)) ([#2270](https://github.com/Jaal-Yantra-Textiles/v2/issues/2270)) ([f9b19d5](https://github.com/Jaal-Yantra-Textiles/v2/commit/f9b19d567a7b8f87826db3e978bf152e3996c9f2)), closes [#2261](https://github.com/Jaal-Yantra-Textiles/v2/issues/2261) [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342) [#2264](https://github.com/Jaal-Yantra-Textiles/v2/issues/2264)

## [13.162.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.162.0...v13.162.1) (2026-09-24)


### Bug Fixes

* **billing:** work orders carry no commission; reverse the 44 backfilled fees ([#2262](https://github.com/Jaal-Yantra-Textiles/v2/issues/2262)) ([#2269](https://github.com/Jaal-Yantra-Textiles/v2/issues/2269)) ([460ef24](https://github.com/Jaal-Yantra-Textiles/v2/commit/460ef2478cd730e6c9e2ce445cddc8a8add4ba63)), closes [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342)

# [13.162.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.161.2...v13.162.0) (2026-09-24)


### Features

* **work-orders:** work_order module + core-order-shape serializer + parity contract ([#2262](https://github.com/Jaal-Yantra-Textiles/v2/issues/2262)) ([#2268](https://github.com/Jaal-Yantra-Textiles/v2/issues/2268)) ([7a315e6](https://github.com/Jaal-Yantra-Textiles/v2/commit/7a315e6d1c5fbe85cfbfc27d788e395800bb52c9)), closes [#2261](https://github.com/Jaal-Yantra-Textiles/v2/issues/2261) [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342) [#2263](https://github.com/Jaal-Yantra-Textiles/v2/issues/2263)

## [13.161.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.161.1...v13.161.2) (2026-09-24)


### Bug Fixes

* **whatsapp:** Finish/Complete run their workflows; photo bursts reply once and ask about the run (System One); moodboard clips aren't proof ([#2260](https://github.com/Jaal-Yantra-Textiles/v2/issues/2260)) ([15d2591](https://github.com/Jaal-Yantra-Textiles/v2/commit/15d25916ea6681a777b79e230f30b1cbe311bf6a)), closes [#2249](https://github.com/Jaal-Yantra-Textiles/v2/issues/2249) [#2248](https://github.com/Jaal-Yantra-Textiles/v2/issues/2248) [#2247](https://github.com/Jaal-Yantra-Textiles/v2/issues/2247)

## [13.161.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.161.0...v13.161.1) (2026-09-24)


### Bug Fixes

* **partners:** a person type is shared by many partners ([#2249](https://github.com/Jaal-Yantra-Textiles/v2/issues/2249)) ([#2259](https://github.com/Jaal-Yantra-Textiles/v2/issues/2259)) ([d3e4f20](https://github.com/Jaal-Yantra-Textiles/v2/commit/d3e4f20afeb28747a2a6c1137bfc6540aee4b8be))
* **partners:** a records scan never files a line's own name as its material ([#2249](https://github.com/Jaal-Yantra-Textiles/v2/issues/2249)) ([#2256](https://github.com/Jaal-Yantra-Textiles/v2/issues/2256)) ([a279a35](https://github.com/Jaal-Yantra-Textiles/v2/commit/a279a354b1eb9278efd7052ec7589078016e5f95))

# [13.161.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.160.0...v13.161.0) (2026-09-24)


### Features

* **ai:** pre-classification helper on AI platform rows (TypeSafe / Codiv); capability scans use it ([#2249](https://github.com/Jaal-Yantra-Textiles/v2/issues/2249)) ([#2255](https://github.com/Jaal-Yantra-Textiles/v2/issues/2255)) ([7d14f4f](https://github.com/Jaal-Yantra-Textiles/v2/commit/7d14f4f18427a7e1a0b686e9dd5de016a68ec523))

# [13.160.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.159.2...v13.160.0) (2026-09-23)


### Bug Fixes

* **partners:** capability scans — a product's kind comes from its title, cloth splits by material, facts stop restating rows ([#2249](https://github.com/Jaal-Yantra-Textiles/v2/issues/2249)) ([#2252](https://github.com/Jaal-Yantra-Textiles/v2/issues/2252)) ([e4a9b57](https://github.com/Jaal-Yantra-Textiles/v2/commit/e4a9b57dee97b12d2a58056b14fcc235b5e5ef60))
* **partners:** capability scans fail fast inside the gateway, list a partner's scans, a towel is a towel ([#2249](https://github.com/Jaal-Yantra-Textiles/v2/issues/2249)) ([#2253](https://github.com/Jaal-Yantra-Textiles/v2/issues/2253)) ([6fc427e](https://github.com/Jaal-Yantra-Textiles/v2/commit/6fc427e64a1a08f2d9a79d1b6766cdff385dfcc6))
* **partners:** records scan — drop designless runs, include legacy store products but never another partner's ([#2249](https://github.com/Jaal-Yantra-Textiles/v2/issues/2249)) ([#2251](https://github.com/Jaal-Yantra-Textiles/v2/issues/2251)) ([8276f0f](https://github.com/Jaal-Yantra-Textiles/v2/commit/8276f0f368eab64ad1bfd68892adf1e09771b26d))


### Features

* **partners:** scan a partner's website into their capability library — preview, then commit ([#2249](https://github.com/Jaal-Yantra-Textiles/v2/issues/2249)) ([#2250](https://github.com/Jaal-Yantra-Textiles/v2/issues/2250)) ([eb4b402](https://github.com/Jaal-Yantra-Textiles/v2/commit/eb4b40263cffe81e1b1f4f0650b5c2735d975d49))

## [13.159.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.159.1...v13.159.2) (2026-09-23)


### Bug Fixes

* **whatsapp:** a partner's Start tap runs the start workflow, so the design leaves Conceptual ([#2247](https://github.com/Jaal-Yantra-Textiles/v2/issues/2247)) ([d5b00b8](https://github.com/Jaal-Yantra-Textiles/v2/commit/d5b00b8c677cf4db7a9636d52e925d04b4b8befa))

## [13.159.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.159.0...v13.159.1) (2026-09-23)


### Bug Fixes

* **shipping:** the split job moves price-less options too, and counts only what moved ([#1983](https://github.com/Jaal-Yantra-Textiles/v2/issues/1983)) ([#2244](https://github.com/Jaal-Yantra-Textiles/v2/issues/2244)) ([b61ec40](https://github.com/Jaal-Yantra-Textiles/v2/commit/b61ec40a5741a54505d33b77653fe2399cee6185))

# [13.159.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.158.0...v13.159.0) (2026-09-23)


### Bug Fixes

* **designs:** a dispatch that mints no work-order stops reporting success ([#2240](https://github.com/Jaal-Yantra-Textiles/v2/issues/2240)) ([ef38aa6](https://github.com/Jaal-Yantra-Textiles/v2/commit/ef38aa68f6584e86bb5b1249be1c6ce91a4935ee))
* **partners:** a partner can only touch shipping options in its own store ([#2243](https://github.com/Jaal-Yantra-Textiles/v2/issues/2243)) ([143409b](https://github.com/Jaal-Yantra-Textiles/v2/commit/143409bb9cef958d39d582e8320de36be0d3b5f2)), closes [#2061](https://github.com/Jaal-Yantra-Textiles/v2/issues/2061)


### Features

* **shipping:** partner shipping gets its own profile — a strict house/partner split ([#1983](https://github.com/Jaal-Yantra-Textiles/v2/issues/1983)) ([#2242](https://github.com/Jaal-Yantra-Textiles/v2/issues/2242)) ([8ce548b](https://github.com/Jaal-Yantra-Textiles/v2/commit/8ce548b33dd4a1f6b186eb73d51ec9c66ef0b050)), closes [#2100](https://github.com/Jaal-Yantra-Textiles/v2/issues/2100)

# [13.158.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.157.0...v13.158.0) (2026-09-23)


### Bug Fixes

* **designs:** a partner's Generate saves to their own board, and the materials show their photographs ([#2017](https://github.com/Jaal-Yantra-Textiles/v2/issues/2017), [#2019](https://github.com/Jaal-Yantra-Textiles/v2/issues/2019)) ([#2224](https://github.com/Jaal-Yantra-Textiles/v2/issues/2224)) ([e1d6aa6](https://github.com/Jaal-Yantra-Textiles/v2/commit/e1d6aa67a2a265bf799818fc770ae660bfd5bfbb)), closes [#1847](https://github.com/Jaal-Yantra-Textiles/v2/issues/1847)
* **moodboard:** images survive export, and the seed route is reachable at all ([#2228](https://github.com/Jaal-Yantra-Textiles/v2/issues/2228), [#2229](https://github.com/Jaal-Yantra-Textiles/v2/issues/2229)) ([#2230](https://github.com/Jaal-Yantra-Textiles/v2/issues/2230)) ([e532b86](https://github.com/Jaal-Yantra-Textiles/v2/commit/e532b86260afd9b2e9a39b91920f73fe8dcfe371)), closes [#2227](https://github.com/Jaal-Yantra-Textiles/v2/issues/2227)
* partners can claim a task they priced themselves; the work-order suites stop refusing ([#2223](https://github.com/Jaal-Yantra-Textiles/v2/issues/2223)) ([#2239](https://github.com/Jaal-Yantra-Textiles/v2/issues/2239)) ([329b9ad](https://github.com/Jaal-Yantra-Textiles/v2/commit/329b9ad7f03d68cfbf10bd7716501c8b5849b9b2)), closes [#2219](https://github.com/Jaal-Yantra-Textiles/v2/issues/2219) [#2219](https://github.com/Jaal-Yantra-Textiles/v2/issues/2219) [#2219](https://github.com/Jaal-Yantra-Textiles/v2/issues/2219) [#2219](https://github.com/Jaal-Yantra-Textiles/v2/issues/2219) [#2219](https://github.com/Jaal-Yantra-Textiles/v2/issues/2219)
* **moodboard:** Save says whether the partner's work is in ([#2231](https://github.com/Jaal-Yantra-Textiles/v2/issues/2231)) ([#2232](https://github.com/Jaal-Yantra-Textiles/v2/issues/2232)) ([45f2776](https://github.com/Jaal-Yantra-Textiles/v2/commit/45f27761f893f9cb29fdafeaa8d0583d09e9a92e)), closes [#2228](https://github.com/Jaal-Yantra-Textiles/v2/issues/2228)
* **e2e:** the admin photo test asserts DOM order, not geometry — it was flaky on CI ([#2226](https://github.com/Jaal-Yantra-Textiles/v2/issues/2226)) ([b70d75b](https://github.com/Jaal-Yantra-Textiles/v2/commit/b70d75b9b7254c852590d0cc4cbbcce3ca28cee3)), closes [#2225](https://github.com/Jaal-Yantra-Textiles/v2/issues/2225)
* **moodboard:** the board reaches the canvas, and the export dialog can be clicked ([#2227](https://github.com/Jaal-Yantra-Textiles/v2/issues/2227)) ([1b93032](https://github.com/Jaal-Yantra-Textiles/v2/commit/1b93032d2120bba4c71f9896ec3886868d27d861)), closes [#2017](https://github.com/Jaal-Yantra-Textiles/v2/issues/2017)
* **ci:** the test pool cap stops shipping a laptop's size to CI ([#2237](https://github.com/Jaal-Yantra-Textiles/v2/issues/2237)) ([18b0862](https://github.com/Jaal-Yantra-Textiles/v2/commit/18b0862d7b879902b8dcb643d6c8f6d132a2fd96)), closes [#2223](https://github.com/Jaal-Yantra-Textiles/v2/issues/2223)
* three live defects — a partner who cannot be found, a dead link, and a currency lottery ([#2106](https://github.com/Jaal-Yantra-Textiles/v2/issues/2106), [#2114](https://github.com/Jaal-Yantra-Textiles/v2/issues/2114)) ([#2219](https://github.com/Jaal-Yantra-Textiles/v2/issues/2219)) ([72bc7b1](https://github.com/Jaal-Yantra-Textiles/v2/commit/72bc7b198b3ad6cd3c15604f7e92f48cd0596513)), closes [#1983](https://github.com/Jaal-Yantra-Textiles/v2/issues/1983) [#1983](https://github.com/Jaal-Yantra-Textiles/v2/issues/1983) [#1979](https://github.com/Jaal-Yantra-Textiles/v2/issues/1979) [#310](https://github.com/Jaal-Yantra-Textiles/v2/issues/310)


### Features

* **moodboard:** starting a board is the partner's decision, not a side effect of opening the page ([#2019](https://github.com/Jaal-Yantra-Textiles/v2/issues/2019)) ([#2225](https://github.com/Jaal-Yantra-Textiles/v2/issues/2225)) ([0155f13](https://github.com/Jaal-Yantra-Textiles/v2/commit/0155f13b9b68626e30600d469dcda8a850fb1e91))

# [13.157.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.156.0...v13.157.0) (2026-09-21)


### Bug Fixes

* **production-runs:** a dependency attached to an already-met upstream releases now, not never ([#2214](https://github.com/Jaal-Yantra-Textiles/v2/issues/2214)) ([#2217](https://github.com/Jaal-Yantra-Textiles/v2/issues/2217)) ([ebbeed6](https://github.com/Jaal-Yantra-Textiles/v2/commit/ebbeed6df846e67df8dbf2042399794ae9e9f579))


### Features

* **whatsapp:** the failures speak the partner's language too — and the acks come out of the dark ([#2216](https://github.com/Jaal-Yantra-Textiles/v2/issues/2216)) ([#2218](https://github.com/Jaal-Yantra-Textiles/v2/issues/2218)) ([21b9f53](https://github.com/Jaal-Yantra-Textiles/v2/commit/21b9f53a5b8415061ac273007be7ecc05c8532ca)), closes [#2213](https://github.com/Jaal-Yantra-Textiles/v2/issues/2213)


### BREAKING CHANGES

* **whatsapp:** the id guard turns 5 tests red across 3 suites, the #2213 suite among
them.

Converted — failures, media, completion/decline, as the issue scoped:

# [13.156.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.155.0...v13.156.0) (2026-09-21)


### Bug Fixes

* **whatsapp:** the Accept survives consent, the reply decides the run — and the acks are written, not printed ([#2211](https://github.com/Jaal-Yantra-Textiles/v2/issues/2211), [#2212](https://github.com/Jaal-Yantra-Textiles/v2/issues/2212)) ([#2213](https://github.com/Jaal-Yantra-Textiles/v2/issues/2213)) ([85458e8](https://github.com/Jaal-Yantra-Textiles/v2/commit/85458e81ab7a28913ce87564e148eff79f53d511))


### Features

* **production-runs:** a board for the runs that are ready and going nowhere ([#2202](https://github.com/Jaal-Yantra-Textiles/v2/issues/2202)) ([#2210](https://github.com/Jaal-Yantra-Textiles/v2/issues/2210)) ([08d482a](https://github.com/Jaal-Yantra-Textiles/v2/commit/08d482aed8939a6af5e0751ec30f2c8f956a1f45)), closes [#2206](https://github.com/Jaal-Yantra-Textiles/v2/issues/2206)
* **production-runs:** somebody is told when a run cannot dispatch itself ([#2202](https://github.com/Jaal-Yantra-Textiles/v2/issues/2202)) ([#2207](https://github.com/Jaal-Yantra-Textiles/v2/issues/2207)) ([03b364d](https://github.com/Jaal-Yantra-Textiles/v2/commit/03b364da36379ea938f63b4d866f38acd92cfafc))

# [13.155.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.154.0...v13.155.0) (2026-09-20)


### Features

* **graph:** a design shows the material it is waiting for ([#2111](https://github.com/Jaal-Yantra-Textiles/v2/issues/2111)) ([#2205](https://github.com/Jaal-Yantra-Textiles/v2/issues/2205)) ([baf54fc](https://github.com/Jaal-Yantra-Textiles/v2/commit/baf54fc880fee27a4aeb44dc92a8986f3ae09191)), closes [#2200](https://github.com/Jaal-Yantra-Textiles/v2/issues/2200) [#2199](https://github.com/Jaal-Yantra-Textiles/v2/issues/2199)
* **production-runs:** a standing rule for what to dispatch when the cloth lands ([#2202](https://github.com/Jaal-Yantra-Textiles/v2/issues/2202)) ([#2206](https://github.com/Jaal-Yantra-Textiles/v2/issues/2206)) ([e842e5a](https://github.com/Jaal-Yantra-Textiles/v2/commit/e842e5ab7a07385b9ea657acaf71502f2765ec18)), closes [#1261](https://github.com/Jaal-Yantra-Textiles/v2/issues/1261)
* **ops:** the design arrival mail is seeded from Data Plumbing, not a Fargate one-off ([#2111](https://github.com/Jaal-Yantra-Textiles/v2/issues/2111)) ([#2203](https://github.com/Jaal-Yantra-Textiles/v2/issues/2203)) ([81c3c23](https://github.com/Jaal-Yantra-Textiles/v2/commit/81c3c23818499e9d886362bfa4dd724b32c3f957)), closes [#2200](https://github.com/Jaal-Yantra-Textiles/v2/issues/2200) [#2200](https://github.com/Jaal-Yantra-Textiles/v2/issues/2200)
* **email:** the lodgement mail says what happens next, not that the design is ready ([#2204](https://github.com/Jaal-Yantra-Textiles/v2/issues/2204)) ([0fe1009](https://github.com/Jaal-Yantra-Textiles/v2/commit/0fe10092eb530be468024b35be7f2a030c890ec4)), closes [#2111](https://github.com/Jaal-Yantra-Textiles/v2/issues/2111)

# [13.154.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.153.0...v13.154.0) (2026-09-20)


### Bug Fixes

* **design-orders:** a cancelled design order cannot be converted to a paid one ([#2186](https://github.com/Jaal-Yantra-Textiles/v2/issues/2186)) ([e02fb84](https://github.com/Jaal-Yantra-Textiles/v2/commit/e02fb84763e39de445b72408317be63366d7ec44))
* **design-orders:** a cancelled design order releases its design ([#2184](https://github.com/Jaal-Yantra-Textiles/v2/issues/2184)) ([f1e2ffc](https://github.com/Jaal-Yantra-Textiles/v2/commit/f1e2ffcf824e339937ac10d12090f25fb1358d4c)), closes [#2179](https://github.com/Jaal-Yantra-Textiles/v2/issues/2179)
* **cart-recovery:** a cancelled design order stops chasing the buyer ([#2185](https://github.com/Jaal-Yantra-Textiles/v2/issues/2185)) ([0791e31](https://github.com/Jaal-Yantra-Textiles/v2/commit/0791e31b831688d9bd9719d2ecfb507198972e5b))
* **checkout:** a guest is asked to sign in, not shown the promotion module's error ([#2194](https://github.com/Jaal-Yantra-Textiles/v2/issues/2194)) ([#2198](https://github.com/Jaal-Yantra-Textiles/v2/issues/2198)) ([28af8e1](https://github.com/Jaal-Yantra-Textiles/v2/commit/28af8e1a08e70d9ba334bd55a56993cd3ba59000))
* **checkout:** a promo code changes the total it is shown next to ([#2194](https://github.com/Jaal-Yantra-Textiles/v2/issues/2194)) ([#2195](https://github.com/Jaal-Yantra-Textiles/v2/issues/2195)) ([4a5dc96](https://github.com/Jaal-Yantra-Textiles/v2/commit/4a5dc961176fe8105aa7b70930430603cceeca88))
* **shipglobal:** convert the carrier's rupees instead of billing them as euros ([#2192](https://github.com/Jaal-Yantra-Textiles/v2/issues/2192)) ([a827458](https://github.com/Jaal-Yantra-Textiles/v2/commit/a827458d418b0dc03a5b1ecea0d01e38d7c2299d))
* **checkout:** the buyer's own country, and an option name that stays in its box ([#2189](https://github.com/Jaal-Yantra-Textiles/v2/issues/2189)) ([280c4d9](https://github.com/Jaal-Yantra-Textiles/v2/commit/280c4d9af97111a88d012755641a7ba6bce65377))
* **mcp:** the design-order tools advertise the country the buyer buys from ([#2190](https://github.com/Jaal-Yantra-Textiles/v2/issues/2190)) ([caa096b](https://github.com/Jaal-Yantra-Textiles/v2/commit/caa096b8c04403a342fc92933fb2181d82e1349a))
* **checkout:** the shipping options are the buyer's own, and they stay on screen ([#2191](https://github.com/Jaal-Yantra-Textiles/v2/issues/2191)) ([213a526](https://github.com/Jaal-Yantra-Textiles/v2/commit/213a5260ae3eb938d3d04324a23c8bec7da3a811))


### Features

* **designs:** a client is told when the cloth for their design arrives ([#2111](https://github.com/Jaal-Yantra-Textiles/v2/issues/2111)) ([#2200](https://github.com/Jaal-Yantra-Textiles/v2/issues/2200)) ([2398e9a](https://github.com/Jaal-Yantra-Textiles/v2/commit/2398e9a96d3d1c6410275fc5f6c19d682f046173))
* **graph:** a design says when it can reach nobody ([#2201](https://github.com/Jaal-Yantra-Textiles/v2/issues/2201)) ([9ff5cd1](https://github.com/Jaal-Yantra-Textiles/v2/commit/9ff5cd17675a39391a2db4f68e5950888494f1a5))
* **graph:** a production run can say what it is waiting on ([#2111](https://github.com/Jaal-Yantra-Textiles/v2/issues/2111) S2) ([#2199](https://github.com/Jaal-Yantra-Textiles/v2/issues/2199)) ([23f17fd](https://github.com/Jaal-Yantra-Textiles/v2/commit/23f17fd1067e198ac8f5dfa076efce7548173883)), closes [#2053](https://github.com/Jaal-Yantra-Textiles/v2/issues/2053)
* **design-orders:** ask who is buying and from where — and stop sending Europeans to Albania ([#2187](https://github.com/Jaal-Yantra-Textiles/v2/issues/2187)) ([8225268](https://github.com/Jaal-Yantra-Textiles/v2/commit/82252680be6529ef71de2df139d12a96ae1859f3))
* **design-orders:** the cart line carries the design's picture ([#2193](https://github.com/Jaal-Yantra-Textiles/v2/issues/2193)) ([1850495](https://github.com/Jaal-Yantra-Textiles/v2/commit/1850495dd43df1ca40728d4587948102ce00caa7))
* **checkout:** the left column is what you fill in, the right is the receipt ([#2196](https://github.com/Jaal-Yantra-Textiles/v2/issues/2196)) ([5953a77](https://github.com/Jaal-Yantra-Textiles/v2/commit/5953a778fde34f4603e7b2e29734aac491b4cef5)), closes [#1787](https://github.com/Jaal-Yantra-Textiles/v2/issues/1787)

# [13.153.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.152.0...v13.153.0) (2026-09-19)


### Bug Fixes

* **deploy:** STORE_URL reaches the containers, so the parameter is not inert ([#2181](https://github.com/Jaal-Yantra-Textiles/v2/issues/2181)) ([e546e96](https://github.com/Jaal-Yantra-Textiles/v2/commit/e546e962daefc82ec836024a777992054df03e8a))
* **#2176:** the design's own cost currency prices its order, and two wizard fixes ([#2179](https://github.com/Jaal-Yantra-Textiles/v2/issues/2179)) ([f8033ab](https://github.com/Jaal-Yantra-Textiles/v2/commit/f8033abb9850d9e63a8fc097707ccc0d6ecc8fca)), closes [#2176](https://github.com/Jaal-Yantra-Textiles/v2/issues/2176) [#2176](https://github.com/Jaal-Yantra-Textiles/v2/issues/2176) [#2177](https://github.com/Jaal-Yantra-Textiles/v2/issues/2177) [#2051](https://github.com/Jaal-Yantra-Textiles/v2/issues/2051) [#1983](https://github.com/Jaal-Yantra-Textiles/v2/issues/1983) [#2177](https://github.com/Jaal-Yantra-Textiles/v2/issues/2177) [#2176](https://github.com/Jaal-Yantra-Textiles/v2/issues/2176) [#2177](https://github.com/Jaal-Yantra-Textiles/v2/issues/2177) [#2176](https://github.com/Jaal-Yantra-Textiles/v2/issues/2176) [#2176](https://github.com/Jaal-Yantra-Textiles/v2/issues/2176) [#2176](https://github.com/Jaal-Yantra-Textiles/v2/issues/2176) [#2176](https://github.com/Jaal-Yantra-Textiles/v2/issues/2176) [#2176](https://github.com/Jaal-Yantra-Textiles/v2/issues/2176) [#2176](https://github.com/Jaal-Yantra-Textiles/v2/issues/2176) [#2177](https://github.com/Jaal-Yantra-Textiles/v2/issues/2177) [#2051](https://github.com/Jaal-Yantra-Textiles/v2/issues/2051) [#2176](https://github.com/Jaal-Yantra-Textiles/v2/issues/2176) [#2177](https://github.com/Jaal-Yantra-Textiles/v2/issues/2177) [#2177](https://github.com/Jaal-Yantra-Textiles/v2/issues/2177)


### Features

* **inventory-orders:** the tax an order carries is visible to both sides ([#2182](https://github.com/Jaal-Yantra-Textiles/v2/issues/2182)) ([12c4d2e](https://github.com/Jaal-Yantra-Textiles/v2/commit/12c4d2e06d4c10db3382d36bbd9b843deb8e0cca))

# [13.152.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.151.0...v13.152.0) (2026-09-19)


### Bug Fixes

* **#2017:** the admin moodboard reads and writes the board, not the legacy column ([#2174](https://github.com/Jaal-Yantra-Textiles/v2/issues/2174)) ([96af4df](https://github.com/Jaal-Yantra-Textiles/v2/commit/96af4df0c1f6dd19bdf2b57ab9779d8f1a27bc07)), closes [#2017](https://github.com/Jaal-Yantra-Textiles/v2/issues/2017) [#2017](https://github.com/Jaal-Yantra-Textiles/v2/issues/2017) [#2017](https://github.com/Jaal-Yantra-Textiles/v2/issues/2017) [#2163](https://github.com/Jaal-Yantra-Textiles/v2/issues/2163) [#2017](https://github.com/Jaal-Yantra-Textiles/v2/issues/2017) [#2163](https://github.com/Jaal-Yantra-Textiles/v2/issues/2163) [#2163](https://github.com/Jaal-Yantra-Textiles/v2/issues/2163) [#2163](https://github.com/Jaal-Yantra-Textiles/v2/issues/2163)
* **#2172:** the unified-order mirror keeps the dye cost through a line edit ([#2173](https://github.com/Jaal-Yantra-Textiles/v2/issues/2173)) ([f462cde](https://github.com/Jaal-Yantra-Textiles/v2/commit/f462cdebefbfb0f30dea683a772aaccac44eaba5)), closes [#2172](https://github.com/Jaal-Yantra-Textiles/v2/issues/2172)


### Features

* **whatsapp:** keep the sender's filename, and acknowledge a burst once ([#2175](https://github.com/Jaal-Yantra-Textiles/v2/issues/2175)) ([d521e5d](https://github.com/Jaal-Yantra-Textiles/v2/commit/d521e5d2c5f17ab0cf98fae59d502739ee337777)), closes [#2017](https://github.com/Jaal-Yantra-Textiles/v2/issues/2017) [#2017](https://github.com/Jaal-Yantra-Textiles/v2/issues/2017) [#2163](https://github.com/Jaal-Yantra-Textiles/v2/issues/2163) [#2017](https://github.com/Jaal-Yantra-Textiles/v2/issues/2017) [#2163](https://github.com/Jaal-Yantra-Textiles/v2/issues/2163) [#2163](https://github.com/Jaal-Yantra-Textiles/v2/issues/2163) [#2163](https://github.com/Jaal-Yantra-Textiles/v2/issues/2163) [#2138](https://github.com/Jaal-Yantra-Textiles/v2/issues/2138)

# [13.151.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.150.0...v13.151.0) (2026-09-19)


### Bug Fixes

* **inventory-orders:** the admin line edit accepts a part-metre, like the partner one already does ([#2169](https://github.com/Jaal-Yantra-Textiles/v2/issues/2169)) ([07c7e04](https://github.com/Jaal-Yantra-Textiles/v2/commit/07c7e04518e54e3650a63aacac3c080c8180f3d6)), closes [#2156](https://github.com/Jaal-Yantra-Textiles/v2/issues/2156)


### Features

* **inventory-orders:** a proforma the partner can sign, generated from the order ([#2170](https://github.com/Jaal-Yantra-Textiles/v2/issues/2170)) ([7dc0126](https://github.com/Jaal-Yantra-Textiles/v2/commit/7dc01266502562f445368c5dfe931ffbaf5e6a49)), closes [#1616](https://github.com/Jaal-Yantra-Textiles/v2/issues/1616)

# [13.150.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.149.0...v13.150.0) (2026-09-19)


### Bug Fixes

* **#2159:** a removed line drops its variant link too, and a job that can finally count the strays ([#2160](https://github.com/Jaal-Yantra-Textiles/v2/issues/2160)) ([9225801](https://github.com/Jaal-Yantra-Textiles/v2/commit/9225801194d7a5f47def9d1259e2910a6e191644)), closes [#2159](https://github.com/Jaal-Yantra-Textiles/v2/issues/2159) [#2158](https://github.com/Jaal-Yantra-Textiles/v2/issues/2158) [#1873](https://github.com/Jaal-Yantra-Textiles/v2/issues/1873) [#1873](https://github.com/Jaal-Yantra-Textiles/v2/issues/1873)


### Features

* **#2019:** a board switcher, and someone else's board is read-only ([#2167](https://github.com/Jaal-Yantra-Textiles/v2/issues/2167)) ([0570640](https://github.com/Jaal-Yantra-Textiles/v2/commit/0570640172796313f033d7cc30e8898ccaa45344)), closes [#2019](https://github.com/Jaal-Yantra-Textiles/v2/issues/2019) [#2017](https://github.com/Jaal-Yantra-Textiles/v2/issues/2017) [#2017](https://github.com/Jaal-Yantra-Textiles/v2/issues/2017) [pre-#2017](https://github.com/pre-/issues/2017)
* **#2017:** a job that says whether the moodboard backfill actually landed ([#2168](https://github.com/Jaal-Yantra-Textiles/v2/issues/2168)) ([b38516d](https://github.com/Jaal-Yantra-Textiles/v2/commit/b38516d2903f6b3da398c1668942635accd523e9)), closes [#2017](https://github.com/Jaal-Yantra-Textiles/v2/issues/2017)
* **#2017:** a moodboard belongs to ONE owner — the admin's and the partner's stop being the same row ([#2163](https://github.com/Jaal-Yantra-Textiles/v2/issues/2163)) ([4fc313c](https://github.com/Jaal-Yantra-Textiles/v2/commit/4fc313c23d09616e9227a404a27f97c0ae57a55f)), closes [#2017](https://github.com/Jaal-Yantra-Textiles/v2/issues/2017) [#1113](https://github.com/Jaal-Yantra-Textiles/v2/issues/1113) [#2019](https://github.com/Jaal-Yantra-Textiles/v2/issues/2019)
* **#2019:** bring the design into the order header, and make the task list a list ([#2162](https://github.com/Jaal-Yantra-Textiles/v2/issues/2162)) ([bb76110](https://github.com/Jaal-Yantra-Textiles/v2/commit/bb761106ce39cdedab95a310b48a8a7a7f5ad998)), closes [#2019](https://github.com/Jaal-Yantra-Textiles/v2/issues/2019) [#2018](https://github.com/Jaal-Yantra-Textiles/v2/issues/2018) [#2018](https://github.com/Jaal-Yantra-Textiles/v2/issues/2018) [#2018](https://github.com/Jaal-Yantra-Textiles/v2/issues/2018)
* **partner-ui:** skeleton remaining pop-in loading windows ([#2165](https://github.com/Jaal-Yantra-Textiles/v2/issues/2165)) ([2a0c85e](https://github.com/Jaal-Yantra-Textiles/v2/commit/2a0c85e0d402f18028ec82a6d4341abe4e2728aa))
* **#2019:** the moodboard card says what is on the board, and the layer controls have names ([#2161](https://github.com/Jaal-Yantra-Textiles/v2/issues/2161)) ([b6685af](https://github.com/Jaal-Yantra-Textiles/v2/commit/b6685afa116937569c3afaa32645db6e49ce6c6b)), closes [#2019](https://github.com/Jaal-Yantra-Textiles/v2/issues/2019) [#2019](https://github.com/Jaal-Yantra-Textiles/v2/issues/2019) [#2017](https://github.com/Jaal-Yantra-Textiles/v2/issues/2017) [#2017](https://github.com/Jaal-Yantra-Textiles/v2/issues/2017)

# [13.149.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.148.0...v13.149.0) (2026-09-19)


### Bug Fixes

* **#2157:** a removed line takes its link with it, and the partner is told the decision ([#2158](https://github.com/Jaal-Yantra-Textiles/v2/issues/2158)) ([77ba6f9](https://github.com/Jaal-Yantra-Textiles/v2/commit/77ba6f9b5d7995292cf0eed5f53aa3e11326c6ac)), closes [#2157](https://github.com/Jaal-Yantra-Textiles/v2/issues/2157) [#2114](https://github.com/Jaal-Yantra-Textiles/v2/issues/2114) [#1873](https://github.com/Jaal-Yantra-Textiles/v2/issues/1873)


### Features

* **partner-ui:** add skeleton loaders to detail and edit pages ([#2155](https://github.com/Jaal-Yantra-Textiles/v2/issues/2155)) ([b5ea778](https://github.com/Jaal-Yantra-Textiles/v2/commit/b5ea778ac06842cbc0498161ef1824927cf5c57d))
* **#1752:** the line-edit grid replaces the drawer, quantities may be decimal, and a removal cannot empty the order ([#2156](https://github.com/Jaal-Yantra-Textiles/v2/issues/2156)) ([4064914](https://github.com/Jaal-Yantra-Textiles/v2/commit/406491433efdbaa074b573b016fce841593af335)), closes [#1752](https://github.com/Jaal-Yantra-Textiles/v2/issues/1752) [#2150](https://github.com/Jaal-Yantra-Textiles/v2/issues/2150) [#2136](https://github.com/Jaal-Yantra-Textiles/v2/issues/2136) [#2153](https://github.com/Jaal-Yantra-Textiles/v2/issues/2153)

# [13.148.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.147.0...v13.148.0) (2026-09-18)


### Bug Fixes

* **#1752:** a re-proposed tax must not charge twice — this is live on prod ([#2153](https://github.com/Jaal-Yantra-Textiles/v2/issues/2153)) ([5e4a4bb](https://github.com/Jaal-Yantra-Textiles/v2/commit/5e4a4bbb568929ad558ae400524e0126f113a8f2)), closes [#1752](https://github.com/Jaal-Yantra-Textiles/v2/issues/1752) [#2150](https://github.com/Jaal-Yantra-Textiles/v2/issues/2150) [#2136](https://github.com/Jaal-Yantra-Textiles/v2/issues/2136) [#2150](https://github.com/Jaal-Yantra-Textiles/v2/issues/2150) [#2136](https://github.com/Jaal-Yantra-Textiles/v2/issues/2136)
* **#2144:** classify the transfer tools, and stop typing a run id as always present ([#2149](https://github.com/Jaal-Yantra-Textiles/v2/issues/2149)) ([9fc533b](https://github.com/Jaal-Yantra-Textiles/v2/commit/9fc533b00d8bf1374fa02295a81bef9cf783a1e9)), closes [#2144](https://github.com/Jaal-Yantra-Textiles/v2/issues/2144) [#2147](https://github.com/Jaal-Yantra-Textiles/v2/issues/2147) [#2147](https://github.com/Jaal-Yantra-Textiles/v2/issues/2147)
* **#2138:** stamp photo_purpose on the event, so the flow's gate can be true ([#2148](https://github.com/Jaal-Yantra-Textiles/v2/issues/2148)) ([073d129](https://github.com/Jaal-Yantra-Textiles/v2/commit/073d129b1958b2ef2140a3cd080bbe5bd683f5c3)), closes [#2138](https://github.com/Jaal-Yantra-Textiles/v2/issues/2138) [#2139](https://github.com/Jaal-Yantra-Textiles/v2/issues/2139) [#2143](https://github.com/Jaal-Yantra-Textiles/v2/issues/2143) [#2143](https://github.com/Jaal-Yantra-Textiles/v2/issues/2143)
* the MCP dispatcher sends booleans as strings, so use_prose never fired ([#2140](https://github.com/Jaal-Yantra-Textiles/v2/issues/2140)) ([0456b34](https://github.com/Jaal-Yantra-Textiles/v2/commit/0456b343823c3c4e36b2fbe668a2e8dccaad8a0a))


### Features

* **#2144:** a button to receive goods, and a receipt that can land in two places ([#2145](https://github.com/Jaal-Yantra-Textiles/v2/issues/2145)) ([9073f5e](https://github.com/Jaal-Yantra-Textiles/v2/commit/9073f5e7e86aa1d725448cab1430c0e8ec5e249f)), closes [#2144](https://github.com/Jaal-Yantra-Textiles/v2/issues/2144) [#2118](https://github.com/Jaal-Yantra-Textiles/v2/issues/2118) [#2111](https://github.com/Jaal-Yantra-Textiles/v2/issues/2111)
* **#2138:** a live photo context stops being silent, and an offer gets read ([#2146](https://github.com/Jaal-Yantra-Textiles/v2/issues/2146)) ([83aaacf](https://github.com/Jaal-Yantra-Textiles/v2/commit/83aaacf0a30dbc08037e88fc61426b2e32a389db)), closes [#2138](https://github.com/Jaal-Yantra-Textiles/v2/issues/2138) [#2143](https://github.com/Jaal-Yantra-Textiles/v2/issues/2143) [#2138](https://github.com/Jaal-Yantra-Textiles/v2/issues/2138) [#2138](https://github.com/Jaal-Yantra-Textiles/v2/issues/2138)
* **#2116:** an agent can finally ask which locations are ours ([#2151](https://github.com/Jaal-Yantra-Textiles/v2/issues/2151)) ([a36bd0a](https://github.com/Jaal-Yantra-Textiles/v2/commit/a36bd0a1c6699bf0c6ecdfc61f3e2f1c4de2eba9)), closes [#2116](https://github.com/Jaal-Yantra-Textiles/v2/issues/2116) [#2147](https://github.com/Jaal-Yantra-Textiles/v2/issues/2147)
* **#2138:** ask for photos and record what they are for, in one action ([#2143](https://github.com/Jaal-Yantra-Textiles/v2/issues/2143)) ([774db8e](https://github.com/Jaal-Yantra-Textiles/v2/commit/774db8ebbb3989da0bd9928f51792e960a3ea4a6)), closes [#2138](https://github.com/Jaal-Yantra-Textiles/v2/issues/2138) [#2138](https://github.com/Jaal-Yantra-Textiles/v2/issues/2138) [#2122](https://github.com/Jaal-Yantra-Textiles/v2/issues/2122) [#2130](https://github.com/Jaal-Yantra-Textiles/v2/issues/2130) [#2138](https://github.com/Jaal-Yantra-Textiles/v2/issues/2138)
* **#2144:** material can move between partners, not just a run's output ([#2147](https://github.com/Jaal-Yantra-Textiles/v2/issues/2147)) ([c670ca7](https://github.com/Jaal-Yantra-Textiles/v2/commit/c670ca7407909fced88cb3fb8e4a600bdabe6efd)), closes [#2144](https://github.com/Jaal-Yantra-Textiles/v2/issues/2144) [#2144](https://github.com/Jaal-Yantra-Textiles/v2/issues/2144) [#891](https://github.com/Jaal-Yantra-Textiles/v2/issues/891) [#2144](https://github.com/Jaal-Yantra-Textiles/v2/issues/2144)
* **#1752:** order-change banner in admin + partner UI, action lock, and e2e ([#2136](https://github.com/Jaal-Yantra-Textiles/v2/issues/2136)) ([eb09e25](https://github.com/Jaal-Yantra-Textiles/v2/commit/eb09e257913dc6d8a4301aa2848a583673f9f996)), closes [#1752](https://github.com/Jaal-Yantra-Textiles/v2/issues/1752) [#1752](https://github.com/Jaal-Yantra-Textiles/v2/issues/1752) [#1752](https://github.com/Jaal-Yantra-Textiles/v2/issues/1752) [#2124](https://github.com/Jaal-Yantra-Textiles/v2/issues/2124) [#2111](https://github.com/Jaal-Yantra-Textiles/v2/issues/2111) [#1752](https://github.com/Jaal-Yantra-Textiles/v2/issues/1752) [#1752](https://github.com/Jaal-Yantra-Textiles/v2/issues/1752) [#2124](https://github.com/Jaal-Yantra-Textiles/v2/issues/2124)
* **#2138:** the vision model says what it SEES; the partner still says why ([#2142](https://github.com/Jaal-Yantra-Textiles/v2/issues/2142)) ([cbe3ac4](https://github.com/Jaal-Yantra-Textiles/v2/commit/cbe3ac4ff68ef90752cbd21fcd1ec2f35bd320a8)), closes [#2138](https://github.com/Jaal-Yantra-Textiles/v2/issues/2138)
* **#2117:** turn the partner assistant ON, and stop commands swallowing questions ([#2141](https://github.com/Jaal-Yantra-Textiles/v2/issues/2141)) ([ff8fa01](https://github.com/Jaal-Yantra-Textiles/v2/commit/ff8fa01aaf83a15481b16c45db8ff6c07c079e65)), closes [#2117](https://github.com/Jaal-Yantra-Textiles/v2/issues/2117) [#2130](https://github.com/Jaal-Yantra-Textiles/v2/issues/2130) [#2135](https://github.com/Jaal-Yantra-Textiles/v2/issues/2135) [#2137](https://github.com/Jaal-Yantra-Textiles/v2/issues/2137)

# [13.147.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.146.0...v13.147.0) (2026-09-18)


### Features

* **#2138:** a photo joins a batch and gets asked about, instead of guessed at ([#2139](https://github.com/Jaal-Yantra-Textiles/v2/issues/2139)) ([b4d0f67](https://github.com/Jaal-Yantra-Textiles/v2/commit/b4d0f6775b2012997b1a3dde64eafe6ef03fd45b)), closes [#2138](https://github.com/Jaal-Yantra-Textiles/v2/issues/2138) [#2130](https://github.com/Jaal-Yantra-Textiles/v2/issues/2130) [#2122](https://github.com/Jaal-Yantra-Textiles/v2/issues/2122)
* **whatsapp:** answer small talk, and let one call test the prose carrier ([#2137](https://github.com/Jaal-Yantra-Textiles/v2/issues/2137)) ([16ac999](https://github.com/Jaal-Yantra-Textiles/v2/commit/16ac9990dcb95fd37e627c2978563dd1bdf66ac1))

# [13.146.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.145.0...v13.146.0) (2026-09-18)


### Bug Fixes

* **#2130:** the language a partner chose at registration decides the message ([#2132](https://github.com/Jaal-Yantra-Textiles/v2/issues/2132)) ([e56ad9c](https://github.com/Jaal-Yantra-Textiles/v2/commit/e56ad9cc3c31f92dacece82d7ee6b9e64a13a300)), closes [#2130](https://github.com/Jaal-Yantra-Textiles/v2/issues/2130) [#2051](https://github.com/Jaal-Yantra-Textiles/v2/issues/2051) [#1983](https://github.com/Jaal-Yantra-Textiles/v2/issues/1983) [#2126](https://github.com/Jaal-Yantra-Textiles/v2/issues/2126)
* **#2116:** the ownership seed must never claim a location is OURS ([#2125](https://github.com/Jaal-Yantra-Textiles/v2/issues/2125)) ([40d71f7](https://github.com/Jaal-Yantra-Textiles/v2/commit/40d71f780c2657b31066abc1f3dcb9652e67c0ca)), closes [#2116](https://github.com/Jaal-Yantra-Textiles/v2/issues/2116) [#2111](https://github.com/Jaal-Yantra-Textiles/v2/issues/2111)
* **#2122:** the prose carrier was unapprovable — its body opened with {{1}} ([#2134](https://github.com/Jaal-Yantra-Textiles/v2/issues/2134)) ([d98cb92](https://github.com/Jaal-Yantra-Textiles/v2/commit/d98cb920a44b96c3dacdb2af229903176c114861)), closes [#2122](https://github.com/Jaal-Yantra-Textiles/v2/issues/2122) [#352](https://github.com/Jaal-Yantra-Textiles/v2/issues/352)


### Features

* **messaging:** a read-only messages API + get_message / list_messages MCP tools ([#2128](https://github.com/Jaal-Yantra-Textiles/v2/issues/2128)) ([6ee5cd1](https://github.com/Jaal-Yantra-Textiles/v2/commit/6ee5cd199b474b1e1ceec117c150a25e6227bfa4)), closes [#2108](https://github.com/Jaal-Yantra-Textiles/v2/issues/2108) [#2111](https://github.com/Jaal-Yantra-Textiles/v2/issues/2111)
* **#2122:** a reminder counts per RULE, not in one shared slot ([#2129](https://github.com/Jaal-Yantra-Textiles/v2/issues/2129)) ([3ad1b81](https://github.com/Jaal-Yantra-Textiles/v2/commit/3ad1b815ddab9f157d755cc07ff52f16b3191612)), closes [#2122](https://github.com/Jaal-Yantra-Textiles/v2/issues/2122) [#2122](https://github.com/Jaal-Yantra-Textiles/v2/issues/2122) [#2122](https://github.com/Jaal-Yantra-Textiles/v2/issues/2122) [#2122](https://github.com/Jaal-Yantra-Textiles/v2/issues/2122)
* **whatsapp:** free-form partner chat via an intent query planner ([#2117](https://github.com/Jaal-Yantra-Textiles/v2/issues/2117)) ([d537637](https://github.com/Jaal-Yantra-Textiles/v2/commit/d537637cf4838f676a4d848cd3b3220f179b63b6))
* **#1752:** partners propose inventory-order line edits + tax; admin approves post-ship ([#2124](https://github.com/Jaal-Yantra-Textiles/v2/issues/2124)) ([8c415ce](https://github.com/Jaal-Yantra-Textiles/v2/commit/8c415ce7c051327e13875a3a9f496f879df3c90b)), closes [#1752](https://github.com/Jaal-Yantra-Textiles/v2/issues/1752) [#1752](https://github.com/Jaal-Yantra-Textiles/v2/issues/1752) [#1752](https://github.com/Jaal-Yantra-Textiles/v2/issues/1752) [#1752](https://github.com/Jaal-Yantra-Textiles/v2/issues/1752) [#2118](https://github.com/Jaal-Yantra-Textiles/v2/issues/2118) [#2118](https://github.com/Jaal-Yantra-Textiles/v2/issues/2118) [#2120](https://github.com/Jaal-Yantra-Textiles/v2/issues/2120)
* **#2122:** template params carry prose — and first contact reads like a person wrote it ([#2126](https://github.com/Jaal-Yantra-Textiles/v2/issues/2126)) ([abc99e8](https://github.com/Jaal-Yantra-Textiles/v2/commit/abc99e8d4578c8f10a21b97d32f5d83d6850a2d9)), closes [#2122](https://github.com/Jaal-Yantra-Textiles/v2/issues/2122) [#2122](https://github.com/Jaal-Yantra-Textiles/v2/issues/2122) [#2117](https://github.com/Jaal-Yantra-Textiles/v2/issues/2117) [#2122](https://github.com/Jaal-Yantra-Textiles/v2/issues/2122) [#1279](https://github.com/Jaal-Yantra-Textiles/v2/issues/1279) [#2122](https://github.com/Jaal-Yantra-Textiles/v2/issues/2122)
* **whatsapp:** the assistant can answer "who is this?" without pretending ([#2135](https://github.com/Jaal-Yantra-Textiles/v2/issues/2135)) ([f783b38](https://github.com/Jaal-Yantra-Textiles/v2/commit/f783b38c7527092f1f7d90779c1b8a89d2a005be))

# [13.145.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.144.0...v13.145.0) (2026-09-18)


### Features

* a partner can finally state who they legally are, and where to pay them ([#2120](https://github.com/Jaal-Yantra-Textiles/v2/issues/2120)) ([11c7e5f](https://github.com/Jaal-Yantra-Textiles/v2/commit/11c7e5f4e68d3760145f0b7c093596229f4c5e4b)), closes [#348](https://github.com/Jaal-Yantra-Textiles/v2/issues/348)
* **#2111 S1:** a run can finally be told to wait for its cloth ([#2112](https://github.com/Jaal-Yantra-Textiles/v2/issues/2112)) ([0d80b4e](https://github.com/Jaal-Yantra-Textiles/v2/commit/0d80b4e73718822437d9b2d0fa066ea88097f312)), closes [#2111](https://github.com/Jaal-Yantra-Textiles/v2/issues/2111) [#1529](https://github.com/Jaal-Yantra-Textiles/v2/issues/1529) [#2111](https://github.com/Jaal-Yantra-Textiles/v2/issues/2111) [#2111](https://github.com/Jaal-Yantra-Textiles/v2/issues/2111)
* **#2111:** our cloth on someone else's bench — receipt, consignment gate, add-only allocation ([#2118](https://github.com/Jaal-Yantra-Textiles/v2/issues/2118)) ([dbca767](https://github.com/Jaal-Yantra-Textiles/v2/commit/dbca767f139e4b2b03e6215fa4088bc6e598b4a8)), closes [#2111](https://github.com/Jaal-Yantra-Textiles/v2/issues/2111) [#2111](https://github.com/Jaal-Yantra-Textiles/v2/issues/2111) [#2115](https://github.com/Jaal-Yantra-Textiles/v2/issues/2115) [#2061](https://github.com/Jaal-Yantra-Textiles/v2/issues/2061) [#2067](https://github.com/Jaal-Yantra-Textiles/v2/issues/2067) [#2111](https://github.com/Jaal-Yantra-Textiles/v2/issues/2111)

# [13.144.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.143.0...v13.144.0) (2026-09-17)


### Bug Fixes

* **#1923:** a paid design line finally produces — the !productId guard is gone ([#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) PR8) ([#2105](https://github.com/Jaal-Yantra-Textiles/v2/issues/2105)) ([20cdcd4](https://github.com/Jaal-Yantra-Textiles/v2/commit/20cdcd4ec42ef9e8dfb42644ed3b165be1f704b8)), closes [#1923](https://github.com/Jaal-Yantra-Textiles/v2/issues/1923) [#1920](https://github.com/Jaal-Yantra-Textiles/v2/issues/1920) [#1919](https://github.com/Jaal-Yantra-Textiles/v2/issues/1919) [#1920](https://github.com/Jaal-Yantra-Textiles/v2/issues/1920)


### Features

* **#1970:** approval finally binds the paid line to the variant it just approved (PR9) ([#2107](https://github.com/Jaal-Yantra-Textiles/v2/issues/2107)) ([b9a476d](https://github.com/Jaal-Yantra-Textiles/v2/commit/b9a476da6a03a86d545b98539d9161b2493bdaea)), closes [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#891](https://github.com/Jaal-Yantra-Textiles/v2/issues/891) [#891](https://github.com/Jaal-Yantra-Textiles/v2/issues/891)
* **#891:** approval gates the goods posting — stock stops entering our books on an unaccepted claim ([#2110](https://github.com/Jaal-Yantra-Textiles/v2/issues/2110)) ([7eb26b3](https://github.com/Jaal-Yantra-Textiles/v2/commit/7eb26b311c4df03797a76a6d56c5c09104b50927)), closes [#891](https://github.com/Jaal-Yantra-Textiles/v2/issues/891) [#891](https://github.com/Jaal-Yantra-Textiles/v2/issues/891) [#891](https://github.com/Jaal-Yantra-Textiles/v2/issues/891)
* **#1970 PR10:** the design-order create half is no longer invisible to the agent ([#2108](https://github.com/Jaal-Yantra-Textiles/v2/issues/2108)) ([6b161d9](https://github.com/Jaal-Yantra-Textiles/v2/commit/6b161d9a42207bc7764f365646a70160f03a3450)), closes [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#2099](https://github.com/Jaal-Yantra-Textiles/v2/issues/2099)

# [13.143.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.142.0...v13.143.0) (2026-09-17)


### Features

* **design-orders:** the operator was told to share a link they were never given ([#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) PR7) ([#2104](https://github.com/Jaal-Yantra-Textiles/v2/issues/2104)) ([bd92297](https://github.com/Jaal-Yantra-Textiles/v2/commit/bd9229798acb52c7abb0b1cf63080198cd216f65)), closes [#2051](https://github.com/Jaal-Yantra-Textiles/v2/issues/2051) [#1817](https://github.com/Jaal-Yantra-Textiles/v2/issues/1817) [#1333](https://github.com/Jaal-Yantra-Textiles/v2/issues/1333) [#1983](https://github.com/Jaal-Yantra-Textiles/v2/issues/1983)

# [13.142.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.141.0...v13.142.0) (2026-09-17)


### Bug Fixes

* **#2062:** a partner created after a region now gets that region ([82fdcd7](https://github.com/Jaal-Yantra-Textiles/v2/commit/82fdcd7992a3aebb208dd89097de870bb9123e67)), closes [#2062](https://github.com/Jaal-Yantra-Textiles/v2/issues/2062) [#1998](https://github.com/Jaal-Yantra-Textiles/v2/issues/1998)
* **#2053:** a partner states its warehouse instead of it being guessed ([568cacb](https://github.com/Jaal-Yantra-Textiles/v2/commit/568cacb6ea5acf305e07afa643bba015375660b8)), closes [#2053](https://github.com/Jaal-Yantra-Textiles/v2/issues/2053) [#2051](https://github.com/Jaal-Yantra-Textiles/v2/issues/2051) [#1983](https://github.com/Jaal-Yantra-Textiles/v2/issues/1983)
* **#2029:** a work-order's KIND is a typed sidecar, not a metadata flag ([c9cde77](https://github.com/Jaal-Yantra-Textiles/v2/commit/c9cde7749eb5fa87819c9ae5d24e4f5a50147989)), closes [#2029](https://github.com/Jaal-Yantra-Textiles/v2/issues/2029) [#1574](https://github.com/Jaal-Yantra-Textiles/v2/issues/1574) [#2029](https://github.com/Jaal-Yantra-Textiles/v2/issues/2029)
* **#1970:** an approval names the design's own variant, not the product's first ([#2072](https://github.com/Jaal-Yantra-Textiles/v2/issues/2072)) ([e7f078f](https://github.com/Jaal-Yantra-Textiles/v2/commit/e7f078fbddcab9eb9ac8fedad27b218b1da4e27a)), closes [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#2070](https://github.com/Jaal-Yantra-Textiles/v2/issues/2070)
* **#2029:** bulk_update_products can actually be previewed ([#2065](https://github.com/Jaal-Yantra-Textiles/v2/issues/2065)) ([0643aa1](https://github.com/Jaal-Yantra-Textiles/v2/commit/0643aa1c0cf4a8404fc869867810b0c63e35a579)), closes [#2029](https://github.com/Jaal-Yantra-Textiles/v2/issues/2029) [#2029](https://github.com/Jaal-Yantra-Textiles/v2/issues/2029) [#1877](https://github.com/Jaal-Yantra-Textiles/v2/issues/1877) [#1930](https://github.com/Jaal-Yantra-Textiles/v2/issues/1930) [#2029](https://github.com/Jaal-Yantra-Textiles/v2/issues/2029)
* **build:** declare @jest/core — a phantom dep was breaking the prod build ([#2093](https://github.com/Jaal-Yantra-Textiles/v2/issues/2093)) ([d156d96](https://github.com/Jaal-Yantra-Textiles/v2/commit/d156d963d19ec458bb3c6e989df89d39d7d75830)), closes [#2088](https://github.com/Jaal-Yantra-Textiles/v2/issues/2088) [#1187](https://github.com/Jaal-Yantra-Textiles/v2/issues/1187) [#2088](https://github.com/Jaal-Yantra-Textiles/v2/issues/2088)
* **mcp:** declare cancel_order_shipment's route as validator-unbound ([#2085](https://github.com/Jaal-Yantra-Textiles/v2/issues/2085)) ([54eb8d8](https://github.com/Jaal-Yantra-Textiles/v2/commit/54eb8d8c3564610ba42153fbda6c68021d436f4c)), closes [#2083](https://github.com/Jaal-Yantra-Textiles/v2/issues/2083)
* **#2062:** explain a region with MORE links than partners, don't "fix" it ([cb68f61](https://github.com/Jaal-Yantra-Textiles/v2/commit/cb68f61e2cdedbb7358c5b833f072b9b20ab5ad2)), closes [#2062](https://github.com/Jaal-Yantra-Textiles/v2/issues/2062)
* **deploy:** four secrets that do not exist have blocked every deploy since 15 Sep ([#2081](https://github.com/Jaal-Yantra-Textiles/v2/issues/2081)) ([72434cb](https://github.com/Jaal-Yantra-Textiles/v2/commit/72434cb6d498c0dcb89b7bc5e9434a02db997f64)), closes [#2071](https://github.com/Jaal-Yantra-Textiles/v2/issues/2071) [#2071](https://github.com/Jaal-Yantra-Textiles/v2/issues/2071) [#2013](https://github.com/Jaal-Yantra-Textiles/v2/issues/2013) [#1992](https://github.com/Jaal-Yantra-Textiles/v2/issues/1992) [#1985](https://github.com/Jaal-Yantra-Textiles/v2/issues/1985) [#2071](https://github.com/Jaal-Yantra-Textiles/v2/issues/2071)
* **mcp:** list_products advertised a status filter that had never worked ([#2076](https://github.com/Jaal-Yantra-Textiles/v2/issues/2076)) ([945ba48](https://github.com/Jaal-Yantra-Textiles/v2/commit/945ba48cd0f33170826ac609f2022babb4c33599))
* main goes green — 8 red tests, one of them a live tenancy leak ([#2096](https://github.com/Jaal-Yantra-Textiles/v2/issues/2096), [#2100](https://github.com/Jaal-Yantra-Textiles/v2/issues/2100)) ([#2102](https://github.com/Jaal-Yantra-Textiles/v2/issues/2102)) ([90f625f](https://github.com/Jaal-Yantra-Textiles/v2/commit/90f625f90918eadf71d22661e8ca85cfe02ecf9a)), closes [#2053](https://github.com/Jaal-Yantra-Textiles/v2/issues/2053) [#2059](https://github.com/Jaal-Yantra-Textiles/v2/issues/2059) [#2062](https://github.com/Jaal-Yantra-Textiles/v2/issues/2062) [#2062](https://github.com/Jaal-Yantra-Textiles/v2/issues/2062) [#2029](https://github.com/Jaal-Yantra-Textiles/v2/issues/2029) [#2029](https://github.com/Jaal-Yantra-Textiles/v2/issues/2029) [#2029](https://github.com/Jaal-Yantra-Textiles/v2/issues/2029) [#2026](https://github.com/Jaal-Yantra-Textiles/v2/issues/2026) [#2062](https://github.com/Jaal-Yantra-Textiles/v2/issues/2062)
* **#2055:** one partner→warehouse resolver, not two copies of it ([6f23d4a](https://github.com/Jaal-Yantra-Textiles/v2/commit/6f23d4a66be607d6466014e074cf29c9cfa89f02)), closes [#2055](https://github.com/Jaal-Yantra-Textiles/v2/issues/2055) [#2053](https://github.com/Jaal-Yantra-Textiles/v2/issues/2053)
* **admin:** partner coverage counted a PAGE as a total — "Europe 31/30" ([#2090](https://github.com/Jaal-Yantra-Textiles/v2/issues/2090)) ([c5bc057](https://github.com/Jaal-Yantra-Textiles/v2/commit/c5bc057b526a9fcbc75f079eaefdac25dda3b498))
* **build:** pin the hoisted @medusajs/types slot, so the image build stops flipping a coin ([#2088](https://github.com/Jaal-Yantra-Textiles/v2/issues/2088)) ([f89b4ad](https://github.com/Jaal-Yantra-Textiles/v2/commit/f89b4ade668794e31bc10839b48bd499931bd0da))
* **social-provider:** Pinterest search reads the connected platform's token ([a7a3d5d](https://github.com/Jaal-Yantra-Textiles/v2/commit/a7a3d5d471283020043ab66f58c89c5f7fd4e962))
* **#2029:** record the unified_order_kind model in the drift contract ([78b9326](https://github.com/Jaal-Yantra-Textiles/v2/commit/78b93262e26681b7a4d5e5bc7c5ba192dd4a3441)), closes [#2029](https://github.com/Jaal-Yantra-Textiles/v2/issues/2029) [#2048](https://github.com/Jaal-Yantra-Textiles/v2/issues/2048) [#2029](https://github.com/Jaal-Yantra-Textiles/v2/issues/2029)
* **social-provider:** resolve Pinterest redirect URI and scope from platform row ([dff13aa](https://github.com/Jaal-Yantra-Textiles/v2/commit/dff13aa56d51056c7c53ee545a5473b7e5bfd08a))
* **#2061:** retire metadata.use_type, and derive what a partner does instead of asking them ([#2067](https://github.com/Jaal-Yantra-Textiles/v2/issues/2067)) ([9d4ccf5](https://github.com/Jaal-Yantra-Textiles/v2/commit/9d4ccf5041777b3863f1201a93cd96fc8cf5c7e4)), closes [#2061](https://github.com/Jaal-Yantra-Textiles/v2/issues/2061) [#2061](https://github.com/Jaal-Yantra-Textiles/v2/issues/2061) [#2061](https://github.com/Jaal-Yantra-Textiles/v2/issues/2061) [#1195](https://github.com/Jaal-Yantra-Textiles/v2/issues/1195) [#2061](https://github.com/Jaal-Yantra-Textiles/v2/issues/2061)
* **#2029:** retire the metadata.unified_order_id backref ([cb18a12](https://github.com/Jaal-Yantra-Textiles/v2/commit/cb18a12f61f68dec136f086bb7c82c4fb4a53684)), closes [#2029](https://github.com/Jaal-Yantra-Textiles/v2/issues/2029) [#2026](https://github.com/Jaal-Yantra-Textiles/v2/issues/2026) [#2026](https://github.com/Jaal-Yantra-Textiles/v2/issues/2026) [#2029](https://github.com/Jaal-Yantra-Textiles/v2/issues/2029)
* **ci:** stacked PRs ran NO checks at all, and that read as green ([#2098](https://github.com/Jaal-Yantra-Textiles/v2/issues/2098)) ([6cad7e3](https://github.com/Jaal-Yantra-Textiles/v2/commit/6cad7e3bd5d00319d85f1e0ec0f7be215f36371a)), closes [#2095](https://github.com/Jaal-Yantra-Textiles/v2/issues/2095) [#2097](https://github.com/Jaal-Yantra-Textiles/v2/issues/2097) [#2095](https://github.com/Jaal-Yantra-Textiles/v2/issues/2095) [#2095](https://github.com/Jaal-Yantra-Textiles/v2/issues/2095) [#2097](https://github.com/Jaal-Yantra-Textiles/v2/issues/2097)
* **#2061:** stop asserting a missing store, and test the merge we claim ([#2069](https://github.com/Jaal-Yantra-Textiles/v2/issues/2069)) ([c873c69](https://github.com/Jaal-Yantra-Textiles/v2/commit/c873c69f30b6362556d00027d3d10e89f33a543a)), closes [#2061](https://github.com/Jaal-Yantra-Textiles/v2/issues/2061) [#2067](https://github.com/Jaal-Yantra-Textiles/v2/issues/2067) [#2068](https://github.com/Jaal-Yantra-Textiles/v2/issues/2068)
* **#2029:** supersession reads the typed children, not the blob ([596e0a6](https://github.com/Jaal-Yantra-Textiles/v2/commit/596e0a6cf7ac7d6fa30f4ed5ab79695c28b57b1d)), closes [#2029](https://github.com/Jaal-Yantra-Textiles/v2/issues/2029) [#2026](https://github.com/Jaal-Yantra-Textiles/v2/issues/2026) [#2043](https://github.com/Jaal-Yantra-Textiles/v2/issues/2043) [#2044](https://github.com/Jaal-Yantra-Textiles/v2/issues/2044) [#2029](https://github.com/Jaal-Yantra-Textiles/v2/issues/2029)
* **social-provider:** surface Pinterest search restriction instead of empty results ([48383e1](https://github.com/Jaal-Yantra-Textiles/v2/commit/48383e13a782a4a5feb75aafdec5d86a8cea0939))
* **#1970:** the buy button must not hold a question the page never asks ([#2078](https://github.com/Jaal-Yantra-Textiles/v2/issues/2078)) ([bfdce5e](https://github.com/Jaal-Yantra-Textiles/v2/commit/bfdce5e50061e1a57af4c13346de807a4ba5e2ed)), closes [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#2075](https://github.com/Jaal-Yantra-Textiles/v2/issues/2075) [#2075](https://github.com/Jaal-Yantra-Textiles/v2/issues/2075) [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970)
* **#2064:** the design order stops deciding currency, region and channel by row 0 ([e85acd1](https://github.com/Jaal-Yantra-Textiles/v2/commit/e85acd14d4c937057321daaca512b4a5be447b69)), closes [#2064](https://github.com/Jaal-Yantra-Textiles/v2/issues/2064) [#2051](https://github.com/Jaal-Yantra-Textiles/v2/issues/2051) [#2053](https://github.com/Jaal-Yantra-Textiles/v2/issues/2053) [#2059](https://github.com/Jaal-Yantra-Textiles/v2/issues/2059)
* **#2059:** the minted product lands in the right catalogue, not stores[0] ([ec12377](https://github.com/Jaal-Yantra-Textiles/v2/commit/ec123779c75fb230042413d6070b1a263a84aa5e)), closes [#2059](https://github.com/Jaal-Yantra-Textiles/v2/issues/2059) [#2051](https://github.com/Jaal-Yantra-Textiles/v2/issues/2051) [#2053](https://github.com/Jaal-Yantra-Textiles/v2/issues/2053) [#1969](https://github.com/Jaal-Yantra-Textiles/v2/issues/1969) [#2030](https://github.com/Jaal-Yantra-Textiles/v2/issues/2030) [#2059](https://github.com/Jaal-Yantra-Textiles/v2/issues/2059)
* **#2030:** the minted variant carries the design's size ([31a9694](https://github.com/Jaal-Yantra-Textiles/v2/commit/31a969400693acaf6464b05d9b46ece5aefe95b3)), closes [#2030](https://github.com/Jaal-Yantra-Textiles/v2/issues/2030) [#1874](https://github.com/Jaal-Yantra-Textiles/v2/issues/1874)
* **ops:** the orphan-mirror job reported a clean sweep without looking ([#2082](https://github.com/Jaal-Yantra-Textiles/v2/issues/2082)) ([d86a14b](https://github.com/Jaal-Yantra-Textiles/v2/commit/d86a14b2d64cc34eb249b67ae6b3e821788f321c)), closes [#107](https://github.com/Jaal-Yantra-Textiles/v2/issues/107)
* **#2030:** the run's own size beats the design's at approval ([e61cd4e](https://github.com/Jaal-Yantra-Textiles/v2/commit/e61cd4ed054e8593ca3b363ababbad0774f5b6df)), closes [#2030](https://github.com/Jaal-Yantra-Textiles/v2/issues/2030) [#1877](https://github.com/Jaal-Yantra-Textiles/v2/issues/1877)
* **#2061:** the shipping profile is saturated, not missing — drop it as evidence ([#2068](https://github.com/Jaal-Yantra-Textiles/v2/issues/2068)) ([b3be72d](https://github.com/Jaal-Yantra-Textiles/v2/commit/b3be72d94c1ec37deb938b2b5e2a398f47024f87)), closes [#2061](https://github.com/Jaal-Yantra-Textiles/v2/issues/2061) [#1195](https://github.com/Jaal-Yantra-Textiles/v2/issues/1195)
* **#1970:** the size group a design mints is inert — and the e2e that proves it had never run ([#2075](https://github.com/Jaal-Yantra-Textiles/v2/issues/2075)) ([9e7f9c0](https://github.com/Jaal-Yantra-Textiles/v2/commit/9e7f9c08ef6d4104c35a901ca4dff9f76c25ce30)), closes [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#1983](https://github.com/Jaal-Yantra-Textiles/v2/issues/1983) [#2051](https://github.com/Jaal-Yantra-Textiles/v2/issues/2051) [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970)
* **#2051:** the storefront names its own currency, not stores[0] ([0e4e160](https://github.com/Jaal-Yantra-Textiles/v2/commit/0e4e1602c1d23dbf8cc36895c1fd7c47376abc4f)), closes [#2051](https://github.com/Jaal-Yantra-Textiles/v2/issues/2051) [#1983](https://github.com/Jaal-Yantra-Textiles/v2/issues/1983) [#1564](https://github.com/Jaal-Yantra-Textiles/v2/issues/1564)
* **#2022:** typecheck — literal i18n keys and complete partner_status union ([bdd25b1](https://github.com/Jaal-Yantra-Textiles/v2/commit/bdd25b161d71d620f354a10f50e161dfc29ecf5a)), closes [#2022](https://github.com/Jaal-Yantra-Textiles/v2/issues/2022)


### Features

* **#2057:** a design backs many variants, and nothing guesses which ([cb1706f](https://github.com/Jaal-Yantra-Textiles/v2/commit/cb1706f70b9a0566142ba04f1f952f186cc45671)), closes [#2057](https://github.com/Jaal-Yantra-Textiles/v2/issues/2057)
* **quotes:** a design sold as several variants can finally be quoted ([#2091](https://github.com/Jaal-Yantra-Textiles/v2/issues/2091)) ([2952ad5](https://github.com/Jaal-Yantra-Textiles/v2/commit/2952ad5059a73a2e1a79a5e96d9fb8082284ff75))
* **#1970:** a design's sizes become a customer choice — and the mint stops crashing on its second run ([#2070](https://github.com/Jaal-Yantra-Textiles/v2/issues/2070)) ([e3a14c4](https://github.com/Jaal-Yantra-Textiles/v2/commit/e3a14c4a9a55a4f46d61173a48a789715464bfdb)), closes [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#1874](https://github.com/Jaal-Yantra-Textiles/v2/issues/1874)
* **#2061:** a partner can have a warehouse without a storefront ([#2066](https://github.com/Jaal-Yantra-Textiles/v2/issues/2066)) ([fb25d65](https://github.com/Jaal-Yantra-Textiles/v2/commit/fb25d6596e846a3567edfcef9557773081defb4d)), closes [#2061](https://github.com/Jaal-Yantra-Textiles/v2/issues/2061) [#2029](https://github.com/Jaal-Yantra-Textiles/v2/issues/2029) [#1877](https://github.com/Jaal-Yantra-Textiles/v2/issues/1877) [#1930](https://github.com/Jaal-Yantra-Textiles/v2/issues/1930) [#2029](https://github.com/Jaal-Yantra-Textiles/v2/issues/2029) [#2061](https://github.com/Jaal-Yantra-Textiles/v2/issues/2061) [#2053](https://github.com/Jaal-Yantra-Textiles/v2/issues/2053) [#2061](https://github.com/Jaal-Yantra-Textiles/v2/issues/2061) [#2029](https://github.com/Jaal-Yantra-Textiles/v2/issues/2029)
* **social-provider:** add Pinterest OAuth provider and platform config ([1764c53](https://github.com/Jaal-Yantra-Textiles/v2/commit/1764c533eac0b05e13c9a055bba1c20ed68e14fb))
* **#2059:** an admin can name the catalogue; a partner's is automatic ([cc8f367](https://github.com/Jaal-Yantra-Textiles/v2/commit/cc8f367c5c9aa09c42b4959ada453abc60e0a78b)), closes [#2059](https://github.com/Jaal-Yantra-Textiles/v2/issues/2059)
* **#2030:** approving a design asks which size, instead of minting none ([5ec32d9](https://github.com/Jaal-Yantra-Textiles/v2/commit/5ec32d9c7ad90c4857a998c3d1b181c7f37494fc)), closes [#2030](https://github.com/Jaal-Yantra-Textiles/v2/issues/2030)
* **#1970 PR5:** attach a buyer to an existing design order, and reprice it ([#2097](https://github.com/Jaal-Yantra-Textiles/v2/issues/2097)) ([40c4e4b](https://github.com/Jaal-Yantra-Textiles/v2/commit/40c4e4b18a798d925281ca22e6fb9fa828bbb0bb)), closes [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#1979](https://github.com/Jaal-Yantra-Textiles/v2/issues/1979) [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#1805](https://github.com/Jaal-Yantra-Textiles/v2/issues/1805) [#1979](https://github.com/Jaal-Yantra-Textiles/v2/issues/1979) [#1900](https://github.com/Jaal-Yantra-Textiles/v2/issues/1900) [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#1946](https://github.com/Jaal-Yantra-Textiles/v2/issues/1946) [#1900](https://github.com/Jaal-Yantra-Textiles/v2/issues/1900) [#1979](https://github.com/Jaal-Yantra-Textiles/v2/issues/1979) [#1800](https://github.com/Jaal-Yantra-Textiles/v2/issues/1800) [#2096](https://github.com/Jaal-Yantra-Textiles/v2/issues/2096) [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#2064](https://github.com/Jaal-Yantra-Textiles/v2/issues/2064)
* **#2022:** backfill partner.designs across all 30 locales + Gemini provider ([ee79de0](https://github.com/Jaal-Yantra-Textiles/v2/commit/ee79de0e2d49cf3a7d013123d5fdaaebe1cca111)), closes [#2022](https://github.com/Jaal-Yantra-Textiles/v2/issues/2022)
* **social-provider:** default Pinterest redirect URI to prod callback path ([33f4edb](https://github.com/Jaal-Yantra-Textiles/v2/commit/33f4edb62008af89de8ea331f4c26f8bfb74a49f))
* **mcp:** expose cancel_order_shipment — voiding a waybill was unreachable ([#2083](https://github.com/Jaal-Yantra-Textiles/v2/issues/2083)) ([0e1d82a](https://github.com/Jaal-Yantra-Textiles/v2/commit/0e1d82ab002b8158a018bffbf3ed200823a6edf3)), closes [#3](https://github.com/Jaal-Yantra-Textiles/v2/issues/3) [#3](https://github.com/Jaal-Yantra-Textiles/v2/issues/3) [#3](https://github.com/Jaal-Yantra-Textiles/v2/issues/3)
* **#2022:** key every design screen under partner.designs and add enum label maps ([9deddae](https://github.com/Jaal-Yantra-Textiles/v2/commit/9deddaea650859a12adb8778ec5a504dae500204)), closes [#2022](https://github.com/Jaal-Yantra-Textiles/v2/issues/2022)
* **mcp:** let update_product_variant set prices — an unpriced live variant could not be fixed from here ([#2089](https://github.com/Jaal-Yantra-Textiles/v2/issues/2089)) ([442f1cf](https://github.com/Jaal-Yantra-Textiles/v2/commit/442f1cf246cebacf31235b11bb0514eaa1cad354))
* **#1970 PR4:** one validated plan for minting a product from a design ([#2095](https://github.com/Jaal-Yantra-Textiles/v2/issues/2095)) ([fd45648](https://github.com/Jaal-Yantra-Textiles/v2/commit/fd45648db75fbcda1593307b4bf189249b720a29)), closes [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#1979](https://github.com/Jaal-Yantra-Textiles/v2/issues/1979) [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#1805](https://github.com/Jaal-Yantra-Textiles/v2/issues/1805) [#1979](https://github.com/Jaal-Yantra-Textiles/v2/issues/1979) [#1900](https://github.com/Jaal-Yantra-Textiles/v2/issues/1900)
* **shipping:** ShipGlobal can quote — it was refused for want of an origin ([#2084](https://github.com/Jaal-Yantra-Textiles/v2/issues/2084)) ([179cde1](https://github.com/Jaal-Yantra-Textiles/v2/commit/179cde1222636991c1273a1a7282aa556c6ea4bc)), closes [#3](https://github.com/Jaal-Yantra-Textiles/v2/issues/3)
* **#1970 PR3:** stamp the variant per RUN, and say what a re-approval changed ([#2094](https://github.com/Jaal-Yantra-Textiles/v2/issues/2094)) ([b2659c8](https://github.com/Jaal-Yantra-Textiles/v2/commit/b2659c87cc022576f16bd90f7189630e2b484383)), closes [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#1970](https://github.com/Jaal-Yantra-Textiles/v2/issues/1970) [#1979](https://github.com/Jaal-Yantra-Textiles/v2/issues/1979)
* **design-orders:** start a design order from the Design Orders screen ([#2092](https://github.com/Jaal-Yantra-Textiles/v2/issues/2092)) ([9c35287](https://github.com/Jaal-Yantra-Textiles/v2/commit/9c35287b2590783e46ad410014b1e1b1f67d85cc)), closes [#1817](https://github.com/Jaal-Yantra-Textiles/v2/issues/1817)
* **design-orders:** the create flow as a stepped RouteFocusModal with a data grid ([#2101](https://github.com/Jaal-Yantra-Textiles/v2/issues/2101)) ([36bfd35](https://github.com/Jaal-Yantra-Textiles/v2/commit/36bfd35a1ea2f7b105757f3be808ce3ef82d83eb)), closes [#2092](https://github.com/Jaal-Yantra-Textiles/v2/issues/2092) [#1900](https://github.com/Jaal-Yantra-Textiles/v2/issues/1900)
* **mcp:** the three shipping reads an agent could not reach — and keep the dead AWB's story ([#2086](https://github.com/Jaal-Yantra-Textiles/v2/issues/2086)) ([00f8730](https://github.com/Jaal-Yantra-Textiles/v2/commit/00f8730faf2963f49d3bf32ecb2bf00fab3bc18b)), closes [#3](https://github.com/Jaal-Yantra-Textiles/v2/issues/3) [#83](https://github.com/Jaal-Yantra-Textiles/v2/issues/83) [#3](https://github.com/Jaal-Yantra-Textiles/v2/issues/3) [#3](https://github.com/Jaal-Yantra-Textiles/v2/issues/3)

# [13.141.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.140.0...v13.141.0) (2026-09-13)


### Bug Fixes

* **#2030:** a partner's "work order" reaches production, and cancelled is a partner_status ([a32ffcb](https://github.com/Jaal-Yantra-Textiles/v2/commit/a32ffcb6b70f73a785d64e6f3286a6d3ecbdc9e4)), closes [#2030](https://github.com/Jaal-Yantra-Textiles/v2/issues/2030) [#2018](https://github.com/Jaal-Yantra-Textiles/v2/issues/2018) [#2030](https://github.com/Jaal-Yantra-Textiles/v2/issues/2030) [#2018](https://github.com/Jaal-Yantra-Textiles/v2/issues/2018)
* **#2028:** a partner's own production is not a platform payable ([5ca3533](https://github.com/Jaal-Yantra-Textiles/v2/commit/5ca353325eece2a0f9ae062d32e71f8b300372a5)), closes [#2028](https://github.com/Jaal-Yantra-Textiles/v2/issues/2028) [#1564](https://github.com/Jaal-Yantra-Textiles/v2/issues/1564) [#2028](https://github.com/Jaal-Yantra-Textiles/v2/issues/2028)
* **#2030:** a per-run mirror is a joinable work-order ([7d66322](https://github.com/Jaal-Yantra-Textiles/v2/commit/7d66322fbc4d8cb4d8253fd6a43753f2c1935892)), closes [#2030](https://github.com/Jaal-Yantra-Textiles/v2/issues/2030) [#2030](https://github.com/Jaal-Yantra-Textiles/v2/issues/2030) [#1597](https://github.com/Jaal-Yantra-Textiles/v2/issues/1597)
* **#2029:** a run's reservations have a typed home, not a JSON scan ([e414137](https://github.com/Jaal-Yantra-Textiles/v2/commit/e414137635d41dbc30a8a28869e451295a06b0bc)), closes [#2029](https://github.com/Jaal-Yantra-Textiles/v2/issues/2029) [#1554](https://github.com/Jaal-Yantra-Textiles/v2/issues/1554) [#1557](https://github.com/Jaal-Yantra-Textiles/v2/issues/1557) [#2029](https://github.com/Jaal-Yantra-Textiles/v2/issues/2029)
* **#2030:** a split's child runs collate instead of minting an order each ([d2bb238](https://github.com/Jaal-Yantra-Textiles/v2/commit/d2bb238ef4ec79105ab2ebd9e4aba83806e0e623)), closes [#2030](https://github.com/Jaal-Yantra-Textiles/v2/issues/2030) [#2026](https://github.com/Jaal-Yantra-Textiles/v2/issues/2026) [#1597](https://github.com/Jaal-Yantra-Textiles/v2/issues/1597)
* **#2026:** a superseded run is not payable ([265a4ca](https://github.com/Jaal-Yantra-Textiles/v2/commit/265a4cab5e273b3be972afdd2971dfa994ddbff7)), closes [#2026](https://github.com/Jaal-Yantra-Textiles/v2/issues/2026)
* **#2028:** admin cost-summary delegates instead of reimplementing ([711b457](https://github.com/Jaal-Yantra-Textiles/v2/commit/711b457d7276bb961ae628693eae3681b60c1774)), closes [#2028](https://github.com/Jaal-Yantra-Textiles/v2/issues/2028)
* **#2018:** clear order-active-edit-section too, which the prop fix pulled in ([4c2d9cd](https://github.com/Jaal-Yantra-Textiles/v2/commit/4c2d9cd367e9b3449b09a5a407509d61f93899dc))
* **#2018:** clear the pre-existing type errors in the files this PR touches ([c235c8c](https://github.com/Jaal-Yantra-Textiles/v2/commit/c235c8c14f537f0151d225daf62439e89c4c811f)), closes [#2018](https://github.com/Jaal-Yantra-Textiles/v2/issues/2018)
* **ops:** DRY_RUN=1 was a lie for positional-arg backfill scripts ([12516c6](https://github.com/Jaal-Yantra-Textiles/v2/commit/12516c67b313ccd6e3902b0ea612805d30ec1132))
* **#2026:** follow metadata.unified_order_id when the D5 link is missing ([a39bd78](https://github.com/Jaal-Yantra-Textiles/v2/commit/a39bd78154b329ebfd9abcd9ea2b02f6f64f52b4)), closes [#2026](https://github.com/Jaal-Yantra-Textiles/v2/issues/2026)
* **inventory-orders:** select is_sample so sample shipments synthesise a contents line ([ba4e7e3](https://github.com/Jaal-Yantra-Textiles/v2/commit/ba4e7e3841fa20e71ff55f1e8280a288ae0613a9)), closes [#2009](https://github.com/Jaal-Yantra-Textiles/v2/issues/2009)
* **#2029:** the house store is decided by the link, not a metadata blob ([58dff2c](https://github.com/Jaal-Yantra-Textiles/v2/commit/58dff2c58f7b68be73fef2735df36f3b5f645a70)), closes [#2029](https://github.com/Jaal-Yantra-Textiles/v2/issues/2029) [#1979](https://github.com/Jaal-Yantra-Textiles/v2/issues/1979) [#1554](https://github.com/Jaal-Yantra-Textiles/v2/issues/1554) [#1557](https://github.com/Jaal-Yantra-Textiles/v2/issues/1557) [#2029](https://github.com/Jaal-Yantra-Textiles/v2/issues/2029)
* **#2030:** the partner never sees a superseded planning artifact ([4b00e99](https://github.com/Jaal-Yantra-Textiles/v2/commit/4b00e996f099a8256290b174403d17f7f2e82975)), closes [#2030](https://github.com/Jaal-Yantra-Textiles/v2/issues/2030) [#843](https://github.com/Jaal-Yantra-Textiles/v2/issues/843)
* **#2030:** the partner order list can see collation ([0bad5de](https://github.com/Jaal-Yantra-Textiles/v2/commit/0bad5de71b092e7c6d71498dd0873a363dceb1a1)), closes [#2030](https://github.com/Jaal-Yantra-Textiles/v2/issues/2030) [#843](https://github.com/Jaal-Yantra-Textiles/v2/issues/843) [#2030](https://github.com/Jaal-Yantra-Textiles/v2/issues/2030) [#1597](https://github.com/Jaal-Yantra-Textiles/v2/issues/1597)
* **#2028:** the sub-partner executing a run can read it ([79a2d8d](https://github.com/Jaal-Yantra-Textiles/v2/commit/79a2d8d085ec95bec19fe15461d44dd2ed2cbc50)), closes [#2028](https://github.com/Jaal-Yantra-Textiles/v2/issues/2028) [#2028](https://github.com/Jaal-Yantra-Textiles/v2/issues/2028)
* **#2018:** two things only the rendered phone screen showed ([e9a7ad2](https://github.com/Jaal-Yantra-Textiles/v2/commit/e9a7ad2dfcc2ebc6c77b7940e84cdb4a7f8b8d08)), closes [#2018](https://github.com/Jaal-Yantra-Textiles/v2/issues/2018)


### Features

* **#2028:** a partner's own production shows as their expense, not our payable ([98375de](https://github.com/Jaal-Yantra-Textiles/v2/commit/98375decf9c1ceca4c723812c0646dcca68d3862)), closes [#2028](https://github.com/Jaal-Yantra-Textiles/v2/issues/2028) [#2040](https://github.com/Jaal-Yantra-Textiles/v2/issues/2040) [#1606](https://github.com/Jaal-Yantra-Textiles/v2/issues/1606) [#2026](https://github.com/Jaal-Yantra-Textiles/v2/issues/2026) [#2028](https://github.com/Jaal-Yantra-Textiles/v2/issues/2028)
* **#2018:** action first, and the run card split by its own seams ([2f810ef](https://github.com/Jaal-Yantra-Textiles/v2/commit/2f810ef74ab588fe56946675ca5d3448ccf032c7)), closes [#2018](https://github.com/Jaal-Yantra-Textiles/v2/issues/2018) [#2022](https://github.com/Jaal-Yantra-Textiles/v2/issues/2022)
* **ops:** backfill-unified-order-links as a maintenance job ([3c047e2](https://github.com/Jaal-Yantra-Textiles/v2/commit/3c047e2fc7327cdc56a0965b25cb3eb34e0e91fa)), closes [#2026](https://github.com/Jaal-Yantra-Textiles/v2/issues/2026)
* **#2018:** the action leads the page, detail is revealed as earned ([dbff1e6](https://github.com/Jaal-Yantra-Textiles/v2/commit/dbff1e6a48ef0aab9f46a2189a89c03b1aaacc6a)), closes [#2018](https://github.com/Jaal-Yantra-Textiles/v2/issues/2018) [#2018](https://github.com/Jaal-Yantra-Textiles/v2/issues/2018)

# [13.140.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.139.0...v13.140.0) (2026-09-13)


### Bug Fixes

* **storefront:** a cold instance with an unreachable backend no longer 500s ([#1993](https://github.com/Jaal-Yantra-Textiles/v2/issues/1993)) ([#2013](https://github.com/Jaal-Yantra-Textiles/v2/issues/2013)) ([804f14a](https://github.com/Jaal-Yantra-Textiles/v2/commit/804f14a2857fd40f07605f313bd3aec34e0b6802)), closes [#1992](https://github.com/Jaal-Yantra-Textiles/v2/issues/1992) [#1992](https://github.com/Jaal-Yantra-Textiles/v2/issues/1992)
* **#2009:** a samples parcel declares real contents, not an empty manifest ([9d6fc4a](https://github.com/Jaal-Yantra-Textiles/v2/commit/9d6fc4ae4d5473f3929d4a3ac8f0f74d0b2946fb)), closes [#2009](https://github.com/Jaal-Yantra-Textiles/v2/issues/2009) [#2006](https://github.com/Jaal-Yantra-Textiles/v2/issues/2006) [#2009](https://github.com/Jaal-Yantra-Textiles/v2/issues/2009)
* **stores:** pick a shipping profile deterministically, not take:1 ([#1983](https://github.com/Jaal-Yantra-Textiles/v2/issues/1983)) ([#2011](https://github.com/Jaal-Yantra-Textiles/v2/issues/2011)) ([221267e](https://github.com/Jaal-Yantra-Textiles/v2/commit/221267e65d36461958eefda505252f0d5d515613)), closes [#1982](https://github.com/Jaal-Yantra-Textiles/v2/issues/1982) [#1176](https://github.com/Jaal-Yantra-Textiles/v2/issues/1176)


### Features

* **mcp:** a tool to link a carrier to a warehouse, and defaultQuery ([#2023](https://github.com/Jaal-Yantra-Textiles/v2/issues/2023)) ([#2024](https://github.com/Jaal-Yantra-Textiles/v2/issues/2024)) ([1a3b0a8](https://github.com/Jaal-Yantra-Textiles/v2/commit/1a3b0a844506487f821180484104d563d4775655)), closes [#2005](https://github.com/Jaal-Yantra-Textiles/v2/issues/2005) [#2007](https://github.com/Jaal-Yantra-Textiles/v2/issues/2007)
* **shipping:** shipping-option write tools + a currency-gatable rule context ([#2010](https://github.com/Jaal-Yantra-Textiles/v2/issues/2010)) ([cc44809](https://github.com/Jaal-Yantra-Textiles/v2/commit/cc4480935949fd5e1ebc3d4bd487ac25da8b2e4a)), closes [#2005](https://github.com/Jaal-Yantra-Textiles/v2/issues/2005) [#2007](https://github.com/Jaal-Yantra-Textiles/v2/issues/2007)

# [13.139.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.138.0...v13.139.0) (2026-09-12)


### Features

* Delhivery scan-push + EPOD webhooks, [#891](https://github.com/Jaal-Yantra-Textiles/v2/issues/891) S3 transfer receipt, and samples/swatch inventory orders ([#2006](https://github.com/Jaal-Yantra-Textiles/v2/issues/2006)) ([5f084a1](https://github.com/Jaal-Yantra-Textiles/v2/commit/5f084a1274c485ca1fcea24d6e08c96934da6ee5)), closes [#888](https://github.com/Jaal-Yantra-Textiles/v2/issues/888) [#888](https://github.com/Jaal-Yantra-Textiles/v2/issues/888) [#1671](https://github.com/Jaal-Yantra-Textiles/v2/issues/1671)

# [13.138.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.137.0...v13.138.0) (2026-09-12)


### Features

* **shipping:** Packlink fulfillment provider — live rates for EU-origin partners ([#2005](https://github.com/Jaal-Yantra-Textiles/v2/issues/2005)) ([87de61d](https://github.com/Jaal-Yantra-Textiles/v2/commit/87de61d037939938ccf057eecfdf1011eaa17e13))

# [13.137.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.136.0...v13.137.0) (2026-09-12)


### Bug Fixes

* **ops:** replay-fx-fanout queues the fanout instead of running it on the request path ([#1996](https://github.com/Jaal-Yantra-Textiles/v2/issues/1996)) ([#1999](https://github.com/Jaal-Yantra-Textiles/v2/issues/1999)) ([2c5ebe0](https://github.com/Jaal-Yantra-Textiles/v2/commit/2c5ebe01427c9ef75a190a1644f51ade6af7e9fa))
* **designs:** the design-link lookup was a row-order lottery, not a test-ordering quirk ([#2003](https://github.com/Jaal-Yantra-Textiles/v2/issues/2003)) ([63be1b9](https://github.com/Jaal-Yantra-Textiles/v2/commit/63be1b911c51ac821966f8df49d2cbc8dc9dff07)), closes [#1983](https://github.com/Jaal-Yantra-Textiles/v2/issues/1983) [#1979](https://github.com/Jaal-Yantra-Textiles/v2/issues/1979)


### Features

* **mcp:** audit the tool-coverage gap, and close 12 high-value holes ([#2002](https://github.com/Jaal-Yantra-Textiles/v2/issues/2002)) ([3161033](https://github.com/Jaal-Yantra-Textiles/v2/commit/3161033a903d146a6f241a2d33fc9be858dae35e)), closes [#1994](https://github.com/Jaal-Yantra-Textiles/v2/issues/1994)
* **production-runs:** record where a completed run's output was banked ([#891](https://github.com/Jaal-Yantra-Textiles/v2/issues/891) S1) ([#2000](https://github.com/Jaal-Yantra-Textiles/v2/issues/2000)) ([7fb1bf9](https://github.com/Jaal-Yantra-Textiles/v2/commit/7fb1bf9135bd8f8d2d1f705161513c0cfbf27073))
* **mcp:** tools to answer "can we actually ship to this region?" ([#1997](https://github.com/Jaal-Yantra-Textiles/v2/issues/1997)) ([a58b00f](https://github.com/Jaal-Yantra-Textiles/v2/commit/a58b00fb5ce65535873d68fee343c01446350706)), closes [#1982](https://github.com/Jaal-Yantra-Textiles/v2/issues/1982) [#1983](https://github.com/Jaal-Yantra-Textiles/v2/issues/1983) [#1907](https://github.com/Jaal-Yantra-Textiles/v2/issues/1907)
* **mcp:** tools to create a payout, and a ledger that can be asked about a period ([#2001](https://github.com/Jaal-Yantra-Textiles/v2/issues/2001)) ([bae74b6](https://github.com/Jaal-Yantra-Textiles/v2/commit/bae74b6020327eb666e26b67513f1013f6863aca))

# [13.136.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.135.0...v13.136.0) (2026-09-11)


### Bug Fixes

* **pricing:** an INR-costed design minted in EUR at ~110x, and production cost now states its currency ([#1979](https://github.com/Jaal-Yantra-Textiles/v2/issues/1979)) ([#1991](https://github.com/Jaal-Yantra-Textiles/v2/issues/1991)) ([b0bff01](https://github.com/Jaal-Yantra-Textiles/v2/commit/b0bff0111fd087e268c3b1bc8e4d038ff3879bf9)), closes [#1805](https://github.com/Jaal-Yantra-Textiles/v2/issues/1805) [#1983](https://github.com/Jaal-Yantra-Textiles/v2/issues/1983)
* **storefront:** stop telling buyers their payment link is invalid when WE are down ([#1985](https://github.com/Jaal-Yantra-Textiles/v2/issues/1985)) ([#1992](https://github.com/Jaal-Yantra-Textiles/v2/issues/1992)) ([fdd4ace](https://github.com/Jaal-Yantra-Textiles/v2/commit/fdd4acebe4cb49881a148a8b7ad5e81639664827))


### Features

* **mcp:** admin tools to create and update a sales region ([#1994](https://github.com/Jaal-Yantra-Textiles/v2/issues/1994)) ([f4a9c7b](https://github.com/Jaal-Yantra-Textiles/v2/commit/f4a9c7b2428abe2a33a641780df0c2b6118a7c0a)), closes [#1907](https://github.com/Jaal-Yantra-Textiles/v2/issues/1907) [#1982](https://github.com/Jaal-Yantra-Textiles/v2/issues/1982)

# [13.135.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.134.1...v13.135.0) (2026-09-10)


### Features

* **storefront:** pay an order edit's balance on cicilabel.com, with the order shown ([#1985](https://github.com/Jaal-Yantra-Textiles/v2/issues/1985)) ([e5c7b7b](https://github.com/Jaal-Yantra-Textiles/v2/commit/e5c7b7b646318a5903b74ddc22d3f7ba7eaf4074)), closes [#1987](https://github.com/Jaal-Yantra-Textiles/v2/issues/1987)

## [13.134.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.134.0...v13.134.1) (2026-09-10)


### Bug Fixes

* **payments:** "Copy payment link" pointed at no host and no page ([#1985](https://github.com/Jaal-Yantra-Textiles/v2/issues/1985)) ([dfea547](https://github.com/Jaal-Yantra-Textiles/v2/commit/dfea547fc55399185133b53660bb5e34c67ad89e))

# [13.134.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.133.0...v13.134.0) (2026-09-10)


### Bug Fixes

* **designs:** the mint's loop-closer missed every re-pointed line, silently ([#1971](https://github.com/Jaal-Yantra-Textiles/v2/issues/1971)) ([15c8b8c](https://github.com/Jaal-Yantra-Textiles/v2/commit/15c8b8c8bfbaa938c6fd7a641e71a35ffe6d0f5e)), closes [#1919](https://github.com/Jaal-Yantra-Textiles/v2/issues/1919) [#1919](https://github.com/Jaal-Yantra-Textiles/v2/issues/1919)


### Features

* **mcp:** a run's cost could be READ but never CREATED ([#1974](https://github.com/Jaal-Yantra-Textiles/v2/issues/1974)) ([d7c69f9](https://github.com/Jaal-Yantra-Textiles/v2/commit/d7c69f995f481e8a4e62e427e9cb41480f174cb4))

# [13.133.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.132.1...v13.133.0) (2026-09-10)


### Bug Fixes

* **ops:** replay-fx-fanout could not reach house stores; make a red e2e visible ([#1968](https://github.com/Jaal-Yantra-Textiles/v2/issues/1968)) ([d33c981](https://github.com/Jaal-Yantra-Textiles/v2/commit/d33c98186eb84199ba1899bf6e00a9d3456f9c62)), closes [#1900](https://github.com/Jaal-Yantra-Textiles/v2/issues/1900) [#1900](https://github.com/Jaal-Yantra-Textiles/v2/issues/1900) [#1963](https://github.com/Jaal-Yantra-Textiles/v2/issues/1963) [#1964](https://github.com/Jaal-Yantra-Textiles/v2/issues/1964)


### Features

* **orders:** ask whether to commission production when re-pointing a design ([#1969](https://github.com/Jaal-Yantra-Textiles/v2/issues/1969)) ([d2e7101](https://github.com/Jaal-Yantra-Textiles/v2/commit/d2e710128c7e6c20f7ac09821f0d7c81c1c2d44b)), closes [#1953](https://github.com/Jaal-Yantra-Textiles/v2/issues/1953) [#1955](https://github.com/Jaal-Yantra-Textiles/v2/issues/1955)
* **inventory-orders:** searchable "Ship from" picker in the shipment modal ([#1967](https://github.com/Jaal-Yantra-Textiles/v2/issues/1967)) ([47c51ae](https://github.com/Jaal-Yantra-Textiles/v2/commit/47c51ae90484541d72cb215a0bb4b1977561068a)), closes [#1961](https://github.com/Jaal-Yantra-Textiles/v2/issues/1961) [#1961](https://github.com/Jaal-Yantra-Textiles/v2/issues/1961) [#1961](https://github.com/Jaal-Yantra-Textiles/v2/issues/1961)

## [13.132.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.132.0...v13.132.1) (2026-09-10)


### Bug Fixes

* **e2e:** the 9 permanently-red admin specs were three real defects ([#1963](https://github.com/Jaal-Yantra-Textiles/v2/issues/1963)) ([#1964](https://github.com/Jaal-Yantra-Textiles/v2/issues/1964)) ([d2e3485](https://github.com/Jaal-Yantra-Textiles/v2/commit/d2e34851c00e229745498663ff3117e254cd19f2)), closes [#1867](https://github.com/Jaal-Yantra-Textiles/v2/issues/1867)

# [13.132.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.131.0...v13.132.0) (2026-09-10)


### Features

* **inventory-orders:** searchable To/From stock-location pickers ([#1961](https://github.com/Jaal-Yantra-Textiles/v2/issues/1961)) ([59e954d](https://github.com/Jaal-Yantra-Textiles/v2/commit/59e954d0129c2c043789402e4140f6972512e1c0)), closes [#947](https://github.com/Jaal-Yantra-Textiles/v2/issues/947) [#1552](https://github.com/Jaal-Yantra-Textiles/v2/issues/1552)

# [13.131.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.130.1...v13.131.0) (2026-09-10)


### Bug Fixes

* **designs:** "do not produce" is an explicit flag, not a missing variant_id ([#1920](https://github.com/Jaal-Yantra-Textiles/v2/issues/1920)) ([#1934](https://github.com/Jaal-Yantra-Textiles/v2/issues/1934)) ([0fc53fb](https://github.com/Jaal-Yantra-Textiles/v2/commit/0fc53fb2a86e1a71972de989042aca2d1b0efba4)), closes [#1919](https://github.com/Jaal-Yantra-Textiles/v2/issues/1919) [#1918](https://github.com/Jaal-Yantra-Textiles/v2/issues/1918) [#1923](https://github.com/Jaal-Yantra-Textiles/v2/issues/1923)
* **production-runs:** 28 completed runs could never be reviewed, and the design page offered the wrong approval ([#1898](https://github.com/Jaal-Yantra-Textiles/v2/issues/1898)) ([#1899](https://github.com/Jaal-Yantra-Textiles/v2/issues/1899)) ([26253df](https://github.com/Jaal-Yantra-Textiles/v2/commit/26253df12013ca1b16422098fa5a63a7717c03d0)), closes [#1805](https://github.com/Jaal-Yantra-Textiles/v2/issues/1805)
* **inventory-orders:** a "compare-and-set" that read then wrote let two sends duplicate a partner assignment ([#780](https://github.com/Jaal-Yantra-Textiles/v2/issues/780)) ([#1778](https://github.com/Jaal-Yantra-Textiles/v2/issues/1778)) ([50d63b2](https://github.com/Jaal-Yantra-Textiles/v2/commit/50d63b2a31f88ed3b69b236445d22355616a1215)), closes [#1775](https://github.com/Jaal-Yantra-Textiles/v2/issues/1775) [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778)
* **web:** a bot's empty POST is not an incident, and a broken tracker is not a success ([#1884](https://github.com/Jaal-Yantra-Textiles/v2/issues/1884)) ([0a5fd45](https://github.com/Jaal-Yantra-Textiles/v2/commit/0a5fd45c150e281044015df1a67753fc40cb84be))
* **admin:** a caller's onSuccess was silently dropping cache invalidation ([#1800](https://github.com/Jaal-Yantra-Textiles/v2/issues/1800)) ([#1802](https://github.com/Jaal-Yantra-Textiles/v2/issues/1802)) ([1840f63](https://github.com/Jaal-Yantra-Textiles/v2/commit/1840f632dfda22a019faaec530fd00ba4680985b)), closes [#1801](https://github.com/Jaal-Yantra-Textiles/v2/issues/1801)
* **checkout:** a card-only region showed "or pay with card" above nothing ([#1841](https://github.com/Jaal-Yantra-Textiles/v2/issues/1841)) ([45d1006](https://github.com/Jaal-Yantra-Textiles/v2/commit/45d10066779413c1e208e87163d3ed8836abf29e)), closes [#38](https://github.com/Jaal-Yantra-Textiles/v2/issues/38)
* **production-runs:** a completed parent recorded no output, and no maintenance job could be previewed from MCP ([#1877](https://github.com/Jaal-Yantra-Textiles/v2/issues/1877)) ([#1930](https://github.com/Jaal-Yantra-Textiles/v2/issues/1930)) ([7486ac4](https://github.com/Jaal-Yantra-Textiles/v2/commit/7486ac4b3911d9e561a9d4cf8f49b0b5f1a6a4b2)), closes [#1805](https://github.com/Jaal-Yantra-Textiles/v2/issues/1805)
* **payments:** a fully-settled payout rendered a bare "Pending" badge ([#1712](https://github.com/Jaal-Yantra-Textiles/v2/issues/1712)) ([#1716](https://github.com/Jaal-Yantra-Textiles/v2/issues/1716)) ([a6f1f7a](https://github.com/Jaal-Yantra-Textiles/v2/commit/a6f1f7aa3b3d105640f21ee581a1e314fbdd173a)), closes [#1636](https://github.com/Jaal-Yantra-Textiles/v2/issues/1636) [#1636](https://github.com/Jaal-Yantra-Textiles/v2/issues/1636) [#1710](https://github.com/Jaal-Yantra-Textiles/v2/issues/1710)
* **ai:** a generation minted a duplicate design per image ([#1721](https://github.com/Jaal-Yantra-Textiles/v2/issues/1721)) ([#1723](https://github.com/Jaal-Yantra-Textiles/v2/issues/1723)) ([3c4a198](https://github.com/Jaal-Yantra-Textiles/v2/commit/3c4a198459696f0ee39bd74f7a387d73fef073d1)), closes [#1698](https://github.com/Jaal-Yantra-Textiles/v2/issues/1698)
* **quotes:** a guesstimate cost can no longer become a firm quoted price ([#1454](https://github.com/Jaal-Yantra-Textiles/v2/issues/1454)) ([#1772](https://github.com/Jaal-Yantra-Textiles/v2/issues/1772)) ([a61031d](https://github.com/Jaal-Yantra-Textiles/v2/commit/a61031d04f106b0b8c7347fa7a34c38e2a74bb9e))
* **deploy:** a missing sharp binary took the server down at boot ([#1729](https://github.com/Jaal-Yantra-Textiles/v2/issues/1729)) ([#1731](https://github.com/Jaal-Yantra-Textiles/v2/issues/1731)) ([1ac3e6d](https://github.com/Jaal-Yantra-Textiles/v2/commit/1ac3e6d585a3ef3c0be108de1134c85ad2fd3a9a)), closes [#1730](https://github.com/Jaal-Yantra-Textiles/v2/issues/1730) [#907](https://github.com/Jaal-Yantra-Textiles/v2/issues/907)
* **admin:** a negotiated price typed into a draft quote reached nothing ([#1806](https://github.com/Jaal-Yantra-Textiles/v2/issues/1806)) ([#1807](https://github.com/Jaal-Yantra-Textiles/v2/issues/1807)) ([5b888a4](https://github.com/Jaal-Yantra-Textiles/v2/commit/5b888a4a146e65a95eff8334f43355344dcb42e9)), closes [#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439) [#1446](https://github.com/Jaal-Yantra-Textiles/v2/issues/1446)
* **payments:** a partial order could be billed for the same receipts again ([#1712](https://github.com/Jaal-Yantra-Textiles/v2/issues/1712)) ([#1715](https://github.com/Jaal-Yantra-Textiles/v2/issues/1715)) ([8d3fa5e](https://github.com/Jaal-Yantra-Textiles/v2/commit/8d3fa5e365db6cf84e1372669cda54aaf4d7c063)), closes [#1617](https://github.com/Jaal-Yantra-Textiles/v2/issues/1617) [#1710](https://github.com/Jaal-Yantra-Textiles/v2/issues/1710) [#1617](https://github.com/Jaal-Yantra-Textiles/v2/issues/1617) [#1613](https://github.com/Jaal-Yantra-Textiles/v2/issues/1613)
* **payments:** a partner ledger reported INR 0 recorded against INR 20,000 that had moved ([#1710](https://github.com/Jaal-Yantra-Textiles/v2/issues/1710)) ([#1711](https://github.com/Jaal-Yantra-Textiles/v2/issues/1711)) ([fa2c13e](https://github.com/Jaal-Yantra-Textiles/v2/commit/fa2c13e17c17cd2ef33c56ab9e3e19a52c9e20bc)), closes [#1612](https://github.com/Jaal-Yantra-Textiles/v2/issues/1612) [#1621](https://github.com/Jaal-Yantra-Textiles/v2/issues/1621) [#1704](https://github.com/Jaal-Yantra-Textiles/v2/issues/1704) [#1613](https://github.com/Jaal-Yantra-Textiles/v2/issues/1613) [#1621](https://github.com/Jaal-Yantra-Textiles/v2/issues/1621) [#1679](https://github.com/Jaal-Yantra-Textiles/v2/issues/1679)
* **payments:** a partner payout is priced without extra_cost — the dye job was never paid ([#1891](https://github.com/Jaal-Yantra-Textiles/v2/issues/1891)) ([#1892](https://github.com/Jaal-Yantra-Textiles/v2/issues/1892)) ([8fa2063](https://github.com/Jaal-Yantra-Textiles/v2/commit/8fa206381bbacf26884ec410411ca950eb335b70))
* **payouts:** a partner's second payout to the same bank account was refused ([#1636](https://github.com/Jaal-Yantra-Textiles/v2/issues/1636) fallout) ([#1775](https://github.com/Jaal-Yantra-Textiles/v2/issues/1775)) ([25e7779](https://github.com/Jaal-Yantra-Textiles/v2/commit/25e777982e8fc02885e79c2902b06402a6fb2152))
* **payments:** a payment could settle another partner's payout ([#1712](https://github.com/Jaal-Yantra-Textiles/v2/issues/1712)) ([#1714](https://github.com/Jaal-Yantra-Textiles/v2/issues/1714)) ([cf261c2](https://github.com/Jaal-Yantra-Textiles/v2/commit/cf261c20671c74c745a27fb208d42f7627150b0a)), closes [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778) [#1710](https://github.com/Jaal-Yantra-Textiles/v2/issues/1710) [#1710](https://github.com/Jaal-Yantra-Textiles/v2/issues/1710) [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778)
* **admin-mcp:** a phantom route, and an inventory item that could be listed and nothing else ([#1905](https://github.com/Jaal-Yantra-Textiles/v2/issues/1905), [#1907](https://github.com/Jaal-Yantra-Textiles/v2/issues/1907)) ([#1906](https://github.com/Jaal-Yantra-Textiles/v2/issues/1906)) ([2d3ef79](https://github.com/Jaal-Yantra-Textiles/v2/commit/2d3ef7969bbd564325bc60265b5e73721d9545e2)), closes [#1893](https://github.com/Jaal-Yantra-Textiles/v2/issues/1893) [#1662](https://github.com/Jaal-Yantra-Textiles/v2/issues/1662) [#1896](https://github.com/Jaal-Yantra-Textiles/v2/issues/1896) [#1896](https://github.com/Jaal-Yantra-Textiles/v2/issues/1896)
* **mcp:** a plan can no longer smuggle a write past the confirm card ([#1757](https://github.com/Jaal-Yantra-Textiles/v2/issues/1757)) ([#1771](https://github.com/Jaal-Yantra-Textiles/v2/issues/1771)) ([322065b](https://github.com/Jaal-Yantra-Textiles/v2/commit/322065b6eb1d6692773648fcda8f342a795d12e0))
* **quotes:** a quote that cannot be PRICED told its buyer it was CLOSED ([#1707](https://github.com/Jaal-Yantra-Textiles/v2/issues/1707)) ([3cea9ec](https://github.com/Jaal-Yantra-Textiles/v2/commit/3cea9ec9663b7ab57c4b8c90efee3427abb79a50)), closes [#1705](https://github.com/Jaal-Yantra-Textiles/v2/issues/1705) [#1703](https://github.com/Jaal-Yantra-Textiles/v2/issues/1703) [#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439)
* **quotes:** a quote with no region checked out through the wrong country's gateway ([#1787](https://github.com/Jaal-Yantra-Textiles/v2/issues/1787)) ([#1788](https://github.com/Jaal-Yantra-Textiles/v2/issues/1788)) ([601cf90](https://github.com/Jaal-Yantra-Textiles/v2/commit/601cf9057eaf94455eb73e6049ec188a21f5069d))
* **production-runs:** a rollup is a heading over jobs, not a job to pay for ([#1877](https://github.com/Jaal-Yantra-Textiles/v2/issues/1877)) ([#1882](https://github.com/Jaal-Yantra-Textiles/v2/issues/1882)) ([4be6174](https://github.com/Jaal-Yantra-Textiles/v2/commit/4be61743786ade242e31c22b38c70957e5acf2a3)), closes [#498](https://github.com/Jaal-Yantra-Textiles/v2/issues/498) [#1871](https://github.com/Jaal-Yantra-Textiles/v2/issues/1871)
* **newsletter:** a suppressed subscriber stayed tagged in Kit and kept receiving broadcasts ([#1784](https://github.com/Jaal-Yantra-Textiles/v2/issues/1784)) ([e98b4f9](https://github.com/Jaal-Yantra-Textiles/v2/commit/e98b4f9b8e38db0b7c8087251cc892c8953d8915)), closes [#1782](https://github.com/Jaal-Yantra-Textiles/v2/issues/1782) [#586](https://github.com/Jaal-Yantra-Textiles/v2/issues/586) [#1339](https://github.com/Jaal-Yantra-Textiles/v2/issues/1339) [#1782](https://github.com/Jaal-Yantra-Textiles/v2/issues/1782) [#1339](https://github.com/Jaal-Yantra-Textiles/v2/issues/1339)
* **design-chat:** a turn that abandons its tool calls now says so ([#1725](https://github.com/Jaal-Yantra-Textiles/v2/issues/1725)) ([#1728](https://github.com/Jaal-Yantra-Textiles/v2/issues/1728)) ([2902a2b](https://github.com/Jaal-Yantra-Textiles/v2/commit/2902a2baa5a404cc7673939aebee5c2bf5fc2608))
* **inventory-orders:** an admin status edit notified nobody ([#771](https://github.com/Jaal-Yantra-Textiles/v2/issues/771)) ([#1780](https://github.com/Jaal-Yantra-Textiles/v2/issues/1780)) ([207e588](https://github.com/Jaal-Yantra-Textiles/v2/commit/207e588ea629322eb49b466caf408f0c94d79440))
* **payments:** an already-paid order was offered as billable, and the submission link shipped inert ([#1710](https://github.com/Jaal-Yantra-Textiles/v2/issues/1710)) ([#1713](https://github.com/Jaal-Yantra-Textiles/v2/issues/1713)) ([f5eb584](https://github.com/Jaal-Yantra-Textiles/v2/commit/f5eb584cd467cb941d6e9c8072701b38f239b465)), closes [#1596](https://github.com/Jaal-Yantra-Textiles/v2/issues/1596) [#1616](https://github.com/Jaal-Yantra-Textiles/v2/issues/1616) [#1679](https://github.com/Jaal-Yantra-Textiles/v2/issues/1679) [#1613](https://github.com/Jaal-Yantra-Textiles/v2/issues/1613) [#1712](https://github.com/Jaal-Yantra-Textiles/v2/issues/1712) [#1613](https://github.com/Jaal-Yantra-Textiles/v2/issues/1613) [#1711](https://github.com/Jaal-Yantra-Textiles/v2/issues/1711) [#1711](https://github.com/Jaal-Yantra-Textiles/v2/issues/1711) [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778) [#1612](https://github.com/Jaal-Yantra-Textiles/v2/issues/1612) [#1712](https://github.com/Jaal-Yantra-Textiles/v2/issues/1712)
* **raw-materials:** an omitted description returned a 500, not a 400 ([#1737](https://github.com/Jaal-Yantra-Textiles/v2/issues/1737)) ([#1741](https://github.com/Jaal-Yantra-Textiles/v2/issues/1741)) ([ba86da3](https://github.com/Jaal-Yantra-Textiles/v2/commit/ba86da350126fc58957b4b1d73c58281f253a7a7)), closes [#1738](https://github.com/Jaal-Yantra-Textiles/v2/issues/1738)
* **quotes:** an open quote told its buyer it was closed ([#1703](https://github.com/Jaal-Yantra-Textiles/v2/issues/1703)) ([b42c3c9](https://github.com/Jaal-Yantra-Textiles/v2/commit/b42c3c956019000feff974bccdd0ba5d2923d67e)), closes [#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439) [#1486](https://github.com/Jaal-Yantra-Textiles/v2/issues/1486)
* **inventory-orders:** an order line resolves a partner variant, then discards it — keep the association ([#1873](https://github.com/Jaal-Yantra-Textiles/v2/issues/1873)) ([#1887](https://github.com/Jaal-Yantra-Textiles/v2/issues/1887)) ([9648afe](https://github.com/Jaal-Yantra-Textiles/v2/commit/9648afe004ad55cbc183962b80cec22f8bb141ce)), closes [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342) [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778)
* **payments:** an order read "INR 0 paid" above INR 20,000 of completed payments ([#1706](https://github.com/Jaal-Yantra-Textiles/v2/issues/1706)) ([eecb559](https://github.com/Jaal-Yantra-Textiles/v2/commit/eecb55943a5d92f0f753dfc058b646823bc0ed1b)), closes [#1679](https://github.com/Jaal-Yantra-Textiles/v2/issues/1679) [#1639](https://github.com/Jaal-Yantra-Textiles/v2/issues/1639) [#1639](https://github.com/Jaal-Yantra-Textiles/v2/issues/1639) [#1704](https://github.com/Jaal-Yantra-Textiles/v2/issues/1704) [#1622](https://github.com/Jaal-Yantra-Textiles/v2/issues/1622) [#1639](https://github.com/Jaal-Yantra-Textiles/v2/issues/1639) [#1679](https://github.com/Jaal-Yantra-Textiles/v2/issues/1679)
* **production-runs:** approval listed at the design's estimate, or at zero, at cost, in usd ([#1914](https://github.com/Jaal-Yantra-Textiles/v2/issues/1914)) ([#1915](https://github.com/Jaal-Yantra-Textiles/v2/issues/1915)) ([f54413f](https://github.com/Jaal-Yantra-Textiles/v2/commit/f54413f9c894e705f0f4c8e0bf3cca029bfe3f69)), closes [#1911](https://github.com/Jaal-Yantra-Textiles/v2/issues/1911) [#1893](https://github.com/Jaal-Yantra-Textiles/v2/issues/1893) [#1622](https://github.com/Jaal-Yantra-Textiles/v2/issues/1622) [#1907](https://github.com/Jaal-Yantra-Textiles/v2/issues/1907) [#1912](https://github.com/Jaal-Yantra-Textiles/v2/issues/1912) [#1854](https://github.com/Jaal-Yantra-Textiles/v2/issues/1854) [#1856](https://github.com/Jaal-Yantra-Textiles/v2/issues/1856) [#1857](https://github.com/Jaal-Yantra-Textiles/v2/issues/1857) [#1857](https://github.com/Jaal-Yantra-Textiles/v2/issues/1857) [#1900](https://github.com/Jaal-Yantra-Textiles/v2/issues/1900) [#1900](https://github.com/Jaal-Yantra-Textiles/v2/issues/1900)
* **payments:** automatic capture, and [#1839](https://github.com/Jaal-Yantra-Textiles/v2/issues/1839)'s Stripe fix never reached prod ([#1842](https://github.com/Jaal-Yantra-Textiles/v2/issues/1842)) ([2672494](https://github.com/Jaal-Yantra-Textiles/v2/commit/2672494c28a15dc27309330b365f29d4a7a4137b)), closes [#1840](https://github.com/Jaal-Yantra-Textiles/v2/issues/1840) [#1840](https://github.com/Jaal-Yantra-Textiles/v2/issues/1840)
* **design-assistant:** base64, not latin1, on the store reference-upload path ([#1759](https://github.com/Jaal-Yantra-Textiles/v2/issues/1759)) ([#1763](https://github.com/Jaal-Yantra-Textiles/v2/issues/1763)) ([bd1ba64](https://github.com/Jaal-Yantra-Textiles/v2/commit/bd1ba64b2e72e6022fed8a206accc790515a26e2))
* **payments:** charge the deposit the quote page promised, not the full total ([#1451](https://github.com/Jaal-Yantra-Textiles/v2/issues/1451)) ([#1774](https://github.com/Jaal-Yantra-Textiles/v2/issues/1774)) ([47800d6](https://github.com/Jaal-Yantra-Textiles/v2/commit/47800d6948535e9360d279221d0d99946b7bffb8))
* **email:** consult the suppression ledger where mail actually leaves the platform ([#1339](https://github.com/Jaal-Yantra-Textiles/v2/issues/1339)) ([#1779](https://github.com/Jaal-Yantra-Textiles/v2/issues/1779)) ([9bc228c](https://github.com/Jaal-Yantra-Textiles/v2/commit/9bc228c396cb1d66938e692999f53a1e4a3ed5b5)), closes [#1333](https://github.com/Jaal-Yantra-Textiles/v2/issues/1333)
* **deploy:** copy sharp's native build instead of rebuilding it, and stop failing the build on it ([#1732](https://github.com/Jaal-Yantra-Textiles/v2/issues/1732)) ([4fb4492](https://github.com/Jaal-Yantra-Textiles/v2/commit/4fb4492f9af1b5515dec7d9cfc9066269f28829c)), closes [#1731](https://github.com/Jaal-Yantra-Textiles/v2/issues/1731)
* **admin:** Create Order crashed on a design the estimator cannot price ([#1811](https://github.com/Jaal-Yantra-Textiles/v2/issues/1811)) ([#1812](https://github.com/Jaal-Yantra-Textiles/v2/issues/1812)) ([f8e0635](https://github.com/Jaal-Yantra-Textiles/v2/commit/f8e0635873d3c685250924d8782c4f01c25e9fa4)), closes [#1564](https://github.com/Jaal-Yantra-Textiles/v2/issues/1564) [#1564](https://github.com/Jaal-Yantra-Textiles/v2/issues/1564)
* **admin:** create_partner 500s — derive the handle and validate duplicates before the first insert ([#1883](https://github.com/Jaal-Yantra-Textiles/v2/issues/1883)) ([c86a96a](https://github.com/Jaal-Yantra-Textiles/v2/commit/c86a96aa03a315d233373b381e22039f0c332a98))
* **backend:** declare @medusajs/js-sdk instead of borrowing a hoisted copy ([#1824](https://github.com/Jaal-Yantra-Textiles/v2/issues/1824)) ([c657e49](https://github.com/Jaal-Yantra-Textiles/v2/commit/c657e49ada5f03b60049af3ca7fad90f765694af)), closes [#1821](https://github.com/Jaal-Yantra-Textiles/v2/issues/1821) [#1821](https://github.com/Jaal-Yantra-Textiles/v2/issues/1821)
* **ui:** delete the phantom message-queue banner; close the approval gate on a lost response ([#1549](https://github.com/Jaal-Yantra-Textiles/v2/issues/1549), [#1371](https://github.com/Jaal-Yantra-Textiles/v2/issues/1371)) ([#1766](https://github.com/Jaal-Yantra-Textiles/v2/issues/1766)) ([57c35a4](https://github.com/Jaal-Yantra-Textiles/v2/commit/57c35a497c68693c888622bb0f78d4bb97ee6526)), closes [#1689](https://github.com/Jaal-Yantra-Textiles/v2/issues/1689)
* **textile:** diagnose failures + transcode HEIC images + retry failed folder extraction ([#1729](https://github.com/Jaal-Yantra-Textiles/v2/issues/1729)) ([da7ff17](https://github.com/Jaal-Yantra-Textiles/v2/commit/da7ff17d07786b266b8b4a65b1260ab3fad0ed36))
* **social-posts:** filter platform dropdown to social category on create ([#1700](https://github.com/Jaal-Yantra-Textiles/v2/issues/1700)) ([1133743](https://github.com/Jaal-Yantra-Textiles/v2/commit/1133743a3f711a53eab1af05671a36f550f3c33d))
* **checkout:** guard Stripe button against a missing Elements provider ([#1823](https://github.com/Jaal-Yantra-Textiles/v2/issues/1823)) ([6f11e2a](https://github.com/Jaal-Yantra-Textiles/v2/commit/6f11e2ae171e6265199815229ed94b3b165d4e63))
* **imagegen:** honour ANY configured ai_image_gen platform, not just Cloudflare ([#1687](https://github.com/Jaal-Yantra-Textiles/v2/issues/1687)) ([c3d2946](https://github.com/Jaal-Yantra-Textiles/v2/commit/c3d2946a615b9a29e6d4cfdea24931817827f4e0)), closes [#1669](https://github.com/Jaal-Yantra-Textiles/v2/issues/1669)
* **ai:** ID extraction timeouts + honest failures; create an order with no customer ([#1813](https://github.com/Jaal-Yantra-Textiles/v2/issues/1813), [#1814](https://github.com/Jaal-Yantra-Textiles/v2/issues/1814), [#1817](https://github.com/Jaal-Yantra-Textiles/v2/issues/1817)) ([#1815](https://github.com/Jaal-Yantra-Textiles/v2/issues/1815)) ([87b4d6e](https://github.com/Jaal-Yantra-Textiles/v2/commit/87b4d6eb5e1c84db0798701636a32d6c7fea7cc9))
* **shiprocket:** live rate calls read the one credential path that is blank ([#1794](https://github.com/Jaal-Yantra-Textiles/v2/issues/1794)) ([e7939c8](https://github.com/Jaal-Yantra-Textiles/v2/commit/e7939c8e8d4c99427b40d2993bf94b72714ca038)), closes [#1788](https://github.com/Jaal-Yantra-Textiles/v2/issues/1788) [#1787](https://github.com/Jaal-Yantra-Textiles/v2/issues/1787) [#769](https://github.com/Jaal-Yantra-Textiles/v2/issues/769) [#1451](https://github.com/Jaal-Yantra-Textiles/v2/issues/1451) [#1451](https://github.com/Jaal-Yantra-Textiles/v2/issues/1451)
* **auth:** MFA challenges were written to one task's memory and verified on another ([#1849](https://github.com/Jaal-Yantra-Textiles/v2/issues/1849)) ([74ccff5](https://github.com/Jaal-Yantra-Textiles/v2/commit/74ccff551541d90d9296975f2d44cb66c96a56b7))
* **admin:** move useRouteModal into drawer body to fix weaver edits crash ([#1868](https://github.com/Jaal-Yantra-Textiles/v2/issues/1868)) ([9bf085b](https://github.com/Jaal-Yantra-Textiles/v2/commit/9bf085be4bb7e970833f543f286b79bfb3da6fbd))
* **design-chat:** one ask, one design — and stop re-asking what it already knows ([#1698](https://github.com/Jaal-Yantra-Textiles/v2/issues/1698)) ([766a8c4](https://github.com/Jaal-Yantra-Textiles/v2/commit/766a8c45a1ed181dac4f9612be59061ab1e58c86)), closes [#1689](https://github.com/Jaal-Yantra-Textiles/v2/issues/1689) [#1691](https://github.com/Jaal-Yantra-Textiles/v2/issues/1691) [#1691](https://github.com/Jaal-Yantra-Textiles/v2/issues/1691) [#1689](https://github.com/Jaal-Yantra-Textiles/v2/issues/1689)
* **payments:** one payment across two payouts, and the fourth home ([#1712](https://github.com/Jaal-Yantra-Textiles/v2/issues/1712)) ([#1733](https://github.com/Jaal-Yantra-Textiles/v2/issues/1733)) ([6bad957](https://github.com/Jaal-Yantra-Textiles/v2/commit/6bad9574f0f3d755a1cecbc9f618494332938ce8)), closes [#1710](https://github.com/Jaal-Yantra-Textiles/v2/issues/1710)
* **config:** platform-cost-config was never registered in production ([#1958](https://github.com/Jaal-Yantra-Textiles/v2/issues/1958)) ([bc0fedc](https://github.com/Jaal-Yantra-Textiles/v2/commit/bc0fedcffc870fb31ba678b3fb6cc060215bc43b)), closes [#1942](https://github.com/Jaal-Yantra-Textiles/v2/issues/1942) [#1950](https://github.com/Jaal-Yantra-Textiles/v2/issues/1950) [#1950](https://github.com/Jaal-Yantra-Textiles/v2/issues/1950) [#1939](https://github.com/Jaal-Yantra-Textiles/v2/issues/1939) [#1942](https://github.com/Jaal-Yantra-Textiles/v2/issues/1942) [#1950](https://github.com/Jaal-Yantra-Textiles/v2/issues/1950)
* **ci:** prod-build has been red on main since [#1788](https://github.com/Jaal-Yantra-Textiles/v2/issues/1788) ([#1787](https://github.com/Jaal-Yantra-Textiles/v2/issues/1787)) ([#1791](https://github.com/Jaal-Yantra-Textiles/v2/issues/1791)) ([a31b295](https://github.com/Jaal-Yantra-Textiles/v2/commit/a31b295ae284781cfc97a1d36a23b21a092431b3))
* **admin:** restore persons select filters broken by sticky-URL change ([#1863](https://github.com/Jaal-Yantra-Textiles/v2/issues/1863)) ([8109141](https://github.com/Jaal-Yantra-Textiles/v2/commit/8109141498e3dc8bd0f6b01307e2ded3e7067ef4)), closes [#1852](https://github.com/Jaal-Yantra-Textiles/v2/issues/1852)
* **textile:** resume one stalled folder at a time, never beside a live run ([#1744](https://github.com/Jaal-Yantra-Textiles/v2/issues/1744)) ([1807a2a](https://github.com/Jaal-Yantra-Textiles/v2/commit/1807a2a353cab7f4d3640f2a006689264f966a9c)), closes [#1743](https://github.com/Jaal-Yantra-Textiles/v2/issues/1743) [#1742](https://github.com/Jaal-Yantra-Textiles/v2/issues/1742)
* **admin:** Save did nothing on the draft's items modal ([#1799](https://github.com/Jaal-Yantra-Textiles/v2/issues/1799)) ([5ccfb1b](https://github.com/Jaal-Yantra-Textiles/v2/commit/5ccfb1be038973a20fcc912490ae7f9d4491fe14))
* **shipping:** Shiprocket quoted RUPEES as the cart's currency (₹890 → A$890) ([#1834](https://github.com/Jaal-Yantra-Textiles/v2/issues/1834)) ([1bf6f36](https://github.com/Jaal-Yantra-Textiles/v2/commit/1bf6f3610387cc90e1bdece627f3ff981e1b4dc8))
* **messaging:** show date on previous messages, not just time ([#1830](https://github.com/Jaal-Yantra-Textiles/v2/issues/1830)) ([dcd96f1](https://github.com/Jaal-Yantra-Textiles/v2/commit/dcd96f1cb04b7203c7980da4768448900e2ef7e6))
* **shipping:** StarFleet stops asking for the deprecated KYC upload scope ([#1832](https://github.com/Jaal-Yantra-Textiles/v2/issues/1832)) ([5b55da2](https://github.com/Jaal-Yantra-Textiles/v2/commit/5b55da20b947e001453a56727ebd74cb512e6326)), closes [#1748](https://github.com/Jaal-Yantra-Textiles/v2/issues/1748) [#5](https://github.com/Jaal-Yantra-Textiles/v2/issues/5)
* **dtdc:** stop quoting FREE shipping from a carrier with no rate API ([#1422](https://github.com/Jaal-Yantra-Textiles/v2/issues/1422)) ([#1767](https://github.com/Jaal-Yantra-Textiles/v2/issues/1767)) ([272818b](https://github.com/Jaal-Yantra-Textiles/v2/commit/272818b7f283ae996f20ece9e5ac80f8f6fa342b)), closes [#1417](https://github.com/Jaal-Yantra-Textiles/v2/issues/1417)
* **checkout:** Stripe offered only a card, behind a tile named after Stripe ([#1839](https://github.com/Jaal-Yantra-Textiles/v2/issues/1839)) ([66d3bde](https://github.com/Jaal-Yantra-Textiles/v2/commit/66d3bde0e4ee280da888f45fd10063f214e59359)), closes [#985](https://github.com/Jaal-Yantra-Textiles/v2/issues/985) [Jaal-Yantra-Textiles/nextjs-starter-medusa#37](https://github.com/Jaal-Yantra-Textiles/nextjs-starter-medusa/issues/37) [#37](https://github.com/Jaal-Yantra-Textiles/v2/issues/37) [#37](https://github.com/Jaal-Yantra-Textiles/v2/issues/37)
* **visual-flows:** subscribe the four crm.* sweep events, and extend the guard that would have caught it ([#1355](https://github.com/Jaal-Yantra-Textiles/v2/issues/1355)) ([#1762](https://github.com/Jaal-Yantra-Textiles/v2/issues/1762)) ([bd458af](https://github.com/Jaal-Yantra-Textiles/v2/commit/bd458af0492ce7aba48580efbd097b65a32246f9))
* **partner-mcp:** the "analytics" tool returns script settings — name it that; delete dead phaseTimer ([#726](https://github.com/Jaal-Yantra-Textiles/v2/issues/726), [#1383](https://github.com/Jaal-Yantra-Textiles/v2/issues/1383)) ([#1765](https://github.com/Jaal-Yantra-Textiles/v2/issues/1765)) ([875528f](https://github.com/Jaal-Yantra-Textiles/v2/commit/875528fed291facbed68bd67c964be469514ff1c))
* **pricing:** the approve door's 0-price and single currency ([#1900](https://github.com/Jaal-Yantra-Textiles/v2/issues/1900)), and the pricers read the policy table ([#1939](https://github.com/Jaal-Yantra-Textiles/v2/issues/1939)) ([#1950](https://github.com/Jaal-Yantra-Textiles/v2/issues/1950)) ([fb04e7e](https://github.com/Jaal-Yantra-Textiles/v2/commit/fb04e7e869709f83cd4dba37be8eaee4af08e50a)), closes [#1942](https://github.com/Jaal-Yantra-Textiles/v2/issues/1942) [#1554](https://github.com/Jaal-Yantra-Textiles/v2/issues/1554)
* **mcp-oauth:** the authorize page treated an MFA challenge as a completed sign-in ([#1888](https://github.com/Jaal-Yantra-Textiles/v2/issues/1888)) ([7864964](https://github.com/Jaal-Yantra-Textiles/v2/commit/78649640455165f355a623ad102f63bd49b93782)), closes [#1873](https://github.com/Jaal-Yantra-Textiles/v2/issues/1873) [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342) [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778)
* **quotes:** the buyer link pointed at a 404 — twice, for two different reasons ([#1702](https://github.com/Jaal-Yantra-Textiles/v2/issues/1702)) ([4df386d](https://github.com/Jaal-Yantra-Textiles/v2/commit/4df386d1db067a6509fe7bd0a9c43a1b763efc4a)), closes [#1420](https://github.com/Jaal-Yantra-Textiles/v2/issues/1420) [#1075](https://github.com/Jaal-Yantra-Textiles/v2/issues/1075) [#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439) [#1420](https://github.com/Jaal-Yantra-Textiles/v2/issues/1420) [#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439)
* **storefront:** the client SDK called localhost:9000 in production ([#1720](https://github.com/Jaal-Yantra-Textiles/v2/issues/1720)) ([#1722](https://github.com/Jaal-Yantra-Textiles/v2/issues/1722)) ([7161ba7](https://github.com/Jaal-Yantra-Textiles/v2/commit/7161ba7e542282695ac9e28012224e890b420324))
* **starfleet:** the host defaults to prod — the cautious default was the broken one ([#1844](https://github.com/Jaal-Yantra-Textiles/v2/issues/1844)) ([0c080c3](https://github.com/Jaal-Yantra-Textiles/v2/commit/0c080c3a0d41499398dc2cd268ebb6a907b2a39a)), closes [#1843](https://github.com/Jaal-Yantra-Textiles/v2/issues/1843)
* **delhivery:** the hourly tracking poll called a method the resolved provider does not have ([#1758](https://github.com/Jaal-Yantra-Textiles/v2/issues/1758)) ([#1764](https://github.com/Jaal-Yantra-Textiles/v2/issues/1764)) ([02c651d](https://github.com/Jaal-Yantra-Textiles/v2/commit/02c651dd43cf4b9fcd2e1ecce75d7771c1370eff))
* **census:** the inline geo payload does not fit on the box that writes it ([#1870](https://github.com/Jaal-Yantra-Textiles/v2/issues/1870)) ([4b8541f](https://github.com/Jaal-Yantra-Textiles/v2/commit/4b8541faa13c93e80034984477de9041f711d254)), closes [#1869](https://github.com/Jaal-Yantra-Textiles/v2/issues/1869)
* **admin-graph:** the inventory photo was rebuilt 7×/second, so the click never landed ([#1902](https://github.com/Jaal-Yantra-Textiles/v2/issues/1902)) ([d737ba3](https://github.com/Jaal-Yantra-Textiles/v2/commit/d737ba3fe9a89f9fd148aba62082124340e687c9))
* **ci:** the last two permanently-red specs were three real defects ([#1956](https://github.com/Jaal-Yantra-Textiles/v2/issues/1956)) ([#1960](https://github.com/Jaal-Yantra-Textiles/v2/issues/1960)) ([fe0760a](https://github.com/Jaal-Yantra-Textiles/v2/commit/fe0760a9f57069c00aafa40d375c028830ccf501))
* **textile:** the library threw on render, and its backfill saw 1000 of 1671 files ([#1699](https://github.com/Jaal-Yantra-Textiles/v2/issues/1699)) ([02218b0](https://github.com/Jaal-Yantra-Textiles/v2/commit/02218b024673dc1982d530523b2249eadd777fc9)), closes [#1697](https://github.com/Jaal-Yantra-Textiles/v2/issues/1697) [#1697](https://github.com/Jaal-Yantra-Textiles/v2/issues/1697) [#1690](https://github.com/Jaal-Yantra-Textiles/v2/issues/1690)
* **designs:** the order's designs read answered "none" about an order full of them ([#1952](https://github.com/Jaal-Yantra-Textiles/v2/issues/1952)) ([fb5643c](https://github.com/Jaal-Yantra-Textiles/v2/commit/fb5643cdb5bee6e7b07bdeb96ac2a76dc979865e)), closes [#101](https://github.com/Jaal-Yantra-Textiles/v2/issues/101) [#101](https://github.com/Jaal-Yantra-Textiles/v2/issues/101) [#3](https://github.com/Jaal-Yantra-Textiles/v2/issues/3) [#3](https://github.com/Jaal-Yantra-Textiles/v2/issues/3) [#1918](https://github.com/Jaal-Yantra-Textiles/v2/issues/1918) [#1919](https://github.com/Jaal-Yantra-Textiles/v2/issues/1919)
* **quotes:** the ordinary checkout charged 100% of a deposit cart ([#1787](https://github.com/Jaal-Yantra-Textiles/v2/issues/1787)) ([#1790](https://github.com/Jaal-Yantra-Textiles/v2/issues/1790)) ([0a243d1](https://github.com/Jaal-Yantra-Textiles/v2/commit/0a243d1da13b1e48dbc97b0e50df80ffe011f749)), closes [#1451](https://github.com/Jaal-Yantra-Textiles/v2/issues/1451) [nextjs-starter-medusa#31](https://github.com/nextjs-starter-medusa/issues/31)
* **build:** the prod image stopped building at Medusa 2.20.1 — two untyped `query` resolves ([#1820](https://github.com/Jaal-Yantra-Textiles/v2/issues/1820)) ([1dd39cf](https://github.com/Jaal-Yantra-Textiles/v2/commit/1dd39cfba1a07ba9f41e4bc72d5f121ce1efd73a)), closes [#1792](https://github.com/Jaal-Yantra-Textiles/v2/issues/1792) [#1811](https://github.com/Jaal-Yantra-Textiles/v2/issues/1811)
* **mcp:** the quote tools could describe a design quote they could never mint ([#1701](https://github.com/Jaal-Yantra-Textiles/v2/issues/1701)) ([0a4135a](https://github.com/Jaal-Yantra-Textiles/v2/commit/0a4135a8a523b334f4269633205da44f53c8cbd5)), closes [#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439) [#1348](https://github.com/Jaal-Yantra-Textiles/v2/issues/1348)
* **cart-recovery:** the reminder sent every buyer to the wrong shop, in the wrong region ([#1795](https://github.com/Jaal-Yantra-Textiles/v2/issues/1795)) ([ec6050e](https://github.com/Jaal-Yantra-Textiles/v2/commit/ec6050e03abb8cf67e1132a61e690010a3285ecd)), closes [#1788](https://github.com/Jaal-Yantra-Textiles/v2/issues/1788) [#1787](https://github.com/Jaal-Yantra-Textiles/v2/issues/1787) [#769](https://github.com/Jaal-Yantra-Textiles/v2/issues/769) [#1451](https://github.com/Jaal-Yantra-Textiles/v2/issues/1451) [#1451](https://github.com/Jaal-Yantra-Textiles/v2/issues/1451)
* **inventory-orders:** the rows didn't sum to the total printed beneath them ([#1894](https://github.com/Jaal-Yantra-Textiles/v2/issues/1894)) ([#1895](https://github.com/Jaal-Yantra-Textiles/v2/issues/1895)) ([df86e42](https://github.com/Jaal-Yantra-Textiles/v2/commit/df86e4292047f0a745abc8b7fc5f3080c21abfcf)), closes [#1892](https://github.com/Jaal-Yantra-Textiles/v2/issues/1892)
* **ai:** the SDK sends `developer` where every provider but OpenAI expects `system` ([#1828](https://github.com/Jaal-Yantra-Textiles/v2/issues/1828)) ([#1829](https://github.com/Jaal-Yantra-Textiles/v2/issues/1829)) ([1c4e6fc](https://github.com/Jaal-Yantra-Textiles/v2/commit/1c4e6fcb3071914d9bf3988ca4d8cf765c712c90))
* **designs,production-runs:** the spine the run already carries, and a variant that can be told apart ([#1872](https://github.com/Jaal-Yantra-Textiles/v2/issues/1872), [#1874](https://github.com/Jaal-Yantra-Textiles/v2/issues/1874)) ([#1881](https://github.com/Jaal-Yantra-Textiles/v2/issues/1881)) ([bb06831](https://github.com/Jaal-Yantra-Textiles/v2/commit/bb06831940136ce0cd80e7b21fd5b911ef1eb18b)), closes [#1877](https://github.com/Jaal-Yantra-Textiles/v2/issues/1877)
* **admin:** the Summary card kept saying 'No items yet' after a save ([#1801](https://github.com/Jaal-Yantra-Textiles/v2/issues/1801)) ([e8c55d6](https://github.com/Jaal-Yantra-Textiles/v2/commit/e8c55d686ace1214efc22421742fa19cccb38291))
* **analytics:** the tracker dies silently in three places, and throws away the 400 we just taught the server to send ([#1884](https://github.com/Jaal-Yantra-Textiles/v2/issues/1884) follow-up) ([#1885](https://github.com/Jaal-Yantra-Textiles/v2/issues/1885)) ([f8ae5e1](https://github.com/Jaal-Yantra-Textiles/v2/commit/f8ae5e131195af0345f7c0e087cd7e10d003855f))
* **payments:** the unpriced-run audit reported every parent run as a debt ([#1712](https://github.com/Jaal-Yantra-Textiles/v2/issues/1712)) ([#1735](https://github.com/Jaal-Yantra-Textiles/v2/issues/1735)) ([bbe0a32](https://github.com/Jaal-Yantra-Textiles/v2/commit/bbe0a32214588cb773c72c2942c8aa4f831e500e)), closes [#1734](https://github.com/Jaal-Yantra-Textiles/v2/issues/1734)
* **mcp:** the validator-coverage suite was red — six core-route tools undeclared, two dry_run twins unaccounted ([#1951](https://github.com/Jaal-Yantra-Textiles/v2/issues/1951)) ([94d370a](https://github.com/Jaal-Yantra-Textiles/v2/commit/94d370a11106dd5c13e73234fc587b46faccf6d3))
* **analytics:** the weekly digest def followed Monday, prod has sent Friday since June ([#1782](https://github.com/Jaal-Yantra-Textiles/v2/issues/1782)) ([#1783](https://github.com/Jaal-Yantra-Textiles/v2/issues/1783)) ([e965141](https://github.com/Jaal-Yantra-Textiles/v2/commit/e965141761d0a3c3c7c6d7798ad974aec442721b)), closes [#586](https://github.com/Jaal-Yantra-Textiles/v2/issues/586)
* **admin-mcp:** three body shapes the unit tests could not have caught ([#1907](https://github.com/Jaal-Yantra-Textiles/v2/issues/1907)) ([#1908](https://github.com/Jaal-Yantra-Textiles/v2/issues/1908)) ([df240a7](https://github.com/Jaal-Yantra-Textiles/v2/commit/df240a7e4793e28dbf6c319aa202bd814503bd8d)), closes [#1906](https://github.com/Jaal-Yantra-Textiles/v2/issues/1906) [#1857](https://github.com/Jaal-Yantra-Textiles/v2/issues/1857)
* **tests:** two of main's four permanently-red specs were stale, not broken ([#1956](https://github.com/Jaal-Yantra-Textiles/v2/issues/1956)) ([#1959](https://github.com/Jaal-Yantra-Textiles/v2/issues/1959)) ([2f436a1](https://github.com/Jaal-Yantra-Textiles/v2/commit/2f436a1def2c24e3c1e0d494a02b9b96475f20f5))
* **census:** weaver edits could never be saved — listAndCount returns a tuple ([#1864](https://github.com/Jaal-Yantra-Textiles/v2/issues/1864)) ([#1865](https://github.com/Jaal-Yantra-Textiles/v2/issues/1865)) ([8e7d4d1](https://github.com/Jaal-Yantra-Textiles/v2/commit/8e7d4d159a71508d781ad50c7ab9b6b5b6431cb8)), closes [#1800](https://github.com/Jaal-Yantra-Textiles/v2/issues/1800)


### Features

* **payments:** a credit can be applied to a payout, and its earmark can be read ([#1712](https://github.com/Jaal-Yantra-Textiles/v2/issues/1712)) ([#1730](https://github.com/Jaal-Yantra-Textiles/v2/issues/1730)) ([7b894e1](https://github.com/Jaal-Yantra-Textiles/v2/commit/7b894e12dd95a2c41368c722952ea5170a807410)), closes [#1679](https://github.com/Jaal-Yantra-Textiles/v2/issues/1679) [#1679](https://github.com/Jaal-Yantra-Textiles/v2/issues/1679)
* **ai:** a cross-process concurrency ceiling for provider-bound AI work ([#1819](https://github.com/Jaal-Yantra-Textiles/v2/issues/1819)) ([#1826](https://github.com/Jaal-Yantra-Textiles/v2/issues/1826)) ([e970dc4](https://github.com/Jaal-Yantra-Textiles/v2/commit/e970dc41ba51211ff1257c006e6d22889ca6830d)), closes [#1742](https://github.com/Jaal-Yantra-Textiles/v2/issues/1742) [#1816](https://github.com/Jaal-Yantra-Textiles/v2/issues/1816)
* **textile:** a library screen and a backfill — the module gets a human ([#1697](https://github.com/Jaal-Yantra-Textiles/v2/issues/1697)) ([7db90b7](https://github.com/Jaal-Yantra-Textiles/v2/commit/7db90b7fd7bb9ae507cc93f7702401685620247a)), closes [#1612](https://github.com/Jaal-Yantra-Textiles/v2/issues/1612) [#1433](https://github.com/Jaal-Yantra-Textiles/v2/issues/1433) [#1690](https://github.com/Jaal-Yantra-Textiles/v2/issues/1690)
* **partner-designs:** a linked design read as "Assigned" whether or not the partner was ever given work ([#1901](https://github.com/Jaal-Yantra-Textiles/v2/issues/1901)) ([33bb037](https://github.com/Jaal-Yantra-Textiles/v2/commit/33bb037d152ba871084a3209694f62f671e2b28a)), closes [#1800](https://github.com/Jaal-Yantra-Textiles/v2/issues/1800)
* **textile-analysis:** a linked module for what a vision model saw, replacing the metadata blob ([#1692](https://github.com/Jaal-Yantra-Textiles/v2/issues/1692)) ([bb1c57d](https://github.com/Jaal-Yantra-Textiles/v2/commit/bb1c57d67c35b6efb5cc254ed1408ab3b5434f92)), closes [#1690](https://github.com/Jaal-Yantra-Textiles/v2/issues/1690)
* **payments:** a partner credit is a record, not a line in a chat log ([#1712](https://github.com/Jaal-Yantra-Textiles/v2/issues/1712)) ([#1717](https://github.com/Jaal-Yantra-Textiles/v2/issues/1717)) ([b079da8](https://github.com/Jaal-Yantra-Textiles/v2/commit/b079da80164fa2c891a52369290c9fe20c7e2e6c)), closes [#1613](https://github.com/Jaal-Yantra-Textiles/v2/issues/1613) [#1557](https://github.com/Jaal-Yantra-Textiles/v2/issues/1557) [#1710](https://github.com/Jaal-Yantra-Textiles/v2/issues/1710) [#1613](https://github.com/Jaal-Yantra-Textiles/v2/issues/1613) [#1557](https://github.com/Jaal-Yantra-Textiles/v2/issues/1557)
* **production-runs:** a run's quantity freezes at SETTLEMENT, not when work starts ([#1708](https://github.com/Jaal-Yantra-Textiles/v2/issues/1708)) ([437096f](https://github.com/Jaal-Yantra-Textiles/v2/commit/437096f5a3eb3d10b4bfc588c20739730d7976f1)), closes [#1694](https://github.com/Jaal-Yantra-Textiles/v2/issues/1694) [#1676](https://github.com/Jaal-Yantra-Textiles/v2/issues/1676) [#1693](https://github.com/Jaal-Yantra-Textiles/v2/issues/1693) [#1557](https://github.com/Jaal-Yantra-Textiles/v2/issues/1557) [#1565](https://github.com/Jaal-Yantra-Textiles/v2/issues/1565) [#1695](https://github.com/Jaal-Yantra-Textiles/v2/issues/1695) [#1695](https://github.com/Jaal-Yantra-Textiles/v2/issues/1695) [#1694](https://github.com/Jaal-Yantra-Textiles/v2/issues/1694) [#1676](https://github.com/Jaal-Yantra-Textiles/v2/issues/1676) [#1693](https://github.com/Jaal-Yantra-Textiles/v2/issues/1693) [#1596](https://github.com/Jaal-Yantra-Textiles/v2/issues/1596)
* **#1816:** a screen for a batch of ID cards — the bell finally links somewhere ([#1838](https://github.com/Jaal-Yantra-Textiles/v2/issues/1838)) ([93d4a89](https://github.com/Jaal-Yantra-Textiles/v2/commit/93d4a89b9fd6720ca2c37e4ea9220e1446681c46)), closes [#1816](https://github.com/Jaal-Yantra-Textiles/v2/issues/1816)
* **admin:** activate an order's balance from the order page, and move the shipment form into a drawer ([#1793](https://github.com/Jaal-Yantra-Textiles/v2/issues/1793)) ([1b9dcc5](https://github.com/Jaal-Yantra-Textiles/v2/commit/1b9dcc57f48a6946a2b80c44f94e4982cc4c7594)), closes [#1788](https://github.com/Jaal-Yantra-Textiles/v2/issues/1788) [#1787](https://github.com/Jaal-Yantra-Textiles/v2/issues/1787) [#769](https://github.com/Jaal-Yantra-Textiles/v2/issues/769) [#1451](https://github.com/Jaal-Yantra-Textiles/v2/issues/1451) [#1451](https://github.com/Jaal-Yantra-Textiles/v2/issues/1451)
* **shipping:** add Delhivery International (StarFleet) cross-border client ([#1748](https://github.com/Jaal-Yantra-Textiles/v2/issues/1748)) ([145baa4](https://github.com/Jaal-Yantra-Textiles/v2/commit/145baa49009e8e979b85fe260d252aa2f739e370)), closes [#3](https://github.com/Jaal-Yantra-Textiles/v2/issues/3)
* **stats:** add partner orders, net fees and payout pipeline to platform stats panel ([#1739](https://github.com/Jaal-Yantra-Textiles/v2/issues/1739)) ([43463c0](https://github.com/Jaal-Yantra-Textiles/v2/commit/43463c0ba574aea9f4b81fd3c1f1889b8a106cd4))
* **shipping:** add ShipGlobal cross-border carrier provider ([#1686](https://github.com/Jaal-Yantra-Textiles/v2/issues/1686)) ([87c98a5](https://github.com/Jaal-Yantra-Textiles/v2/commit/87c98a51dcad63a97bd87e20f0fdcc6caa59a8cc))
* **shipping:** add ShipGlobal to the external-platforms create/edit form ([#1688](https://github.com/Jaal-Yantra-Textiles/v2/issues/1688)) ([83bb1d7](https://github.com/Jaal-Yantra-Textiles/v2/commit/83bb1d7051c94168023455ea5e05108ab1938919))
* **checkout:** adopt the modern single-page checkout layout ([#1818](https://github.com/Jaal-Yantra-Textiles/v2/issues/1818)) ([a8ab1b5](https://github.com/Jaal-Yantra-Textiles/v2/commit/a8ab1b58848b6ceca0f33972f2f9675e7483fa8e)), closes [#32](https://github.com/Jaal-Yantra-Textiles/v2/issues/32) [#32](https://github.com/Jaal-Yantra-Textiles/v2/issues/32) [#31](https://github.com/Jaal-Yantra-Textiles/v2/issues/31)
* **mcp:** an MCP door to the email templates — list, read, create, edit, retire ([#1949](https://github.com/Jaal-Yantra-Textiles/v2/issues/1949)) ([9f3b28a](https://github.com/Jaal-Yantra-Textiles/v2/commit/9f3b28a264c4e915e92c111fb9430cad727554ba))
* **designs:** approving run output sets Commerce_Ready, once the design has been PHOTOGRAPHED ([#1920](https://github.com/Jaal-Yantra-Textiles/v2/issues/1920)) ([#1940](https://github.com/Jaal-Yantra-Textiles/v2/issues/1940)) ([8b1fe34](https://github.com/Jaal-Yantra-Textiles/v2/commit/8b1fe34b52811b0afbd26e6218179439a5109f7d))
* **inventory-orders:** assign a partner to a historical order without commissioning it ([#1737](https://github.com/Jaal-Yantra-Textiles/v2/issues/1737)) ([#1740](https://github.com/Jaal-Yantra-Textiles/v2/issues/1740)) ([0830dbc](https://github.com/Jaal-Yantra-Textiles/v2/commit/0830dbc3e8614ef3031205333ac0ee506baf153a)), closes [#1547](https://github.com/Jaal-Yantra-Textiles/v2/issues/1547)
* **admin:** assistant history + media picker as route modals over the chat ([#1890](https://github.com/Jaal-Yantra-Textiles/v2/issues/1890)) ([4dc9404](https://github.com/Jaal-Yantra-Textiles/v2/commit/4dc940427cfa4e91531cab386eb5ae0158ff98c4))
* **designs:** attach and detach the design behind an order item, and tell the customer honestly ([#1918](https://github.com/Jaal-Yantra-Textiles/v2/issues/1918)) ([#1944](https://github.com/Jaal-Yantra-Textiles/v2/issues/1944)) ([b95743d](https://github.com/Jaal-Yantra-Textiles/v2/commit/b95743da3bf746a423fed167fa9fd6d771d62b54)), closes [#1919](https://github.com/Jaal-Yantra-Textiles/v2/issues/1919) [#1919](https://github.com/Jaal-Yantra-Textiles/v2/issues/1919) [#1919](https://github.com/Jaal-Yantra-Textiles/v2/issues/1919) [#1943](https://github.com/Jaal-Yantra-Textiles/v2/issues/1943) [#1937](https://github.com/Jaal-Yantra-Textiles/v2/issues/1937)
* **engagement:** backfill email_engagement from Kit subscriber stats, and recompute on a schedule ([#1785](https://github.com/Jaal-Yantra-Textiles/v2/issues/1785)) ([#1786](https://github.com/Jaal-Yantra-Textiles/v2/issues/1786)) ([2f197a6](https://github.com/Jaal-Yantra-Textiles/v2/commit/2f197a667dbd4abf253550306b0e75754ec68057)), closes [#881](https://github.com/Jaal-Yantra-Textiles/v2/issues/881)
* **designs:** bind a design to an ORDER ITEM with a real link, not a metadata string ([#1919](https://github.com/Jaal-Yantra-Textiles/v2/issues/1919)) ([#1931](https://github.com/Jaal-Yantra-Textiles/v2/issues/1931)) ([e0ddfe1](https://github.com/Jaal-Yantra-Textiles/v2/commit/e0ddfe1c5efa2ab827839f455e590c8374ad3745)), closes [#1918](https://github.com/Jaal-Yantra-Textiles/v2/issues/1918) [#1921](https://github.com/Jaal-Yantra-Textiles/v2/issues/1921) [#1918](https://github.com/Jaal-Yantra-Textiles/v2/issues/1918) [#1923](https://github.com/Jaal-Yantra-Textiles/v2/issues/1923) [#1920](https://github.com/Jaal-Yantra-Textiles/v2/issues/1920)
* **storefront:** chat-based design editor + on-the-fly image analysis + Cloudflare image gen ([#1669](https://github.com/Jaal-Yantra-Textiles/v2/issues/1669)) ([a78134d](https://github.com/Jaal-Yantra-Textiles/v2/commit/a78134d21aa30b414e4cce3422046ead52087de0)), closes [#1676](https://github.com/Jaal-Yantra-Textiles/v2/issues/1676)
* **designs:** collate a partner's designs into ONE work-order by default ([#1746](https://github.com/Jaal-Yantra-Textiles/v2/issues/1746)) ([110eceb](https://github.com/Jaal-Yantra-Textiles/v2/commit/110eceb62de2ef4d31171298bf36cab5728cbceb)), closes [#1597](https://github.com/Jaal-Yantra-Textiles/v2/issues/1597) [#1597](https://github.com/Jaal-Yantra-Textiles/v2/issues/1597)
* **admin:** collate designs for a partner as a stepped wizard ([#1803](https://github.com/Jaal-Yantra-Textiles/v2/issues/1803)) ([#1804](https://github.com/Jaal-Yantra-Textiles/v2/issues/1804)) ([733b01e](https://github.com/Jaal-Yantra-Textiles/v2/commit/733b01e71f594557217925fc68a5e581ad9d158e)), closes [#1597](https://github.com/Jaal-Yantra-Textiles/v2/issues/1597) [#1263](https://github.com/Jaal-Yantra-Textiles/v2/issues/1263) [#826](https://github.com/Jaal-Yantra-Textiles/v2/issues/826)
* **payments:** collect the order balance — the second half nothing could ever charge ([#1451](https://github.com/Jaal-Yantra-Textiles/v2/issues/1451)) ([#1792](https://github.com/Jaal-Yantra-Textiles/v2/issues/1792)) ([2748b8f](https://github.com/Jaal-Yantra-Textiles/v2/commit/2748b8f1ba5bb812417e82f52cec69da47fe7981)), closes [#1788](https://github.com/Jaal-Yantra-Textiles/v2/issues/1788) [#1787](https://github.com/Jaal-Yantra-Textiles/v2/issues/1787) [#769](https://github.com/Jaal-Yantra-Textiles/v2/issues/769)
* **production:** commission the run as part of the design change, so the work has an owner ([#1953](https://github.com/Jaal-Yantra-Textiles/v2/issues/1953)) ([#1955](https://github.com/Jaal-Yantra-Textiles/v2/issues/1955)) ([86fe564](https://github.com/Jaal-Yantra-Textiles/v2/commit/86fe564c76ec6a51bd49e407f363297440e4a0c7)), closes [#1918](https://github.com/Jaal-Yantra-Textiles/v2/issues/1918) [#3](https://github.com/Jaal-Yantra-Textiles/v2/issues/3)
* **ops:** correct a production run's quantity, past the guard that freezes it ([#1694](https://github.com/Jaal-Yantra-Textiles/v2/issues/1694)) ([4576c54](https://github.com/Jaal-Yantra-Textiles/v2/commit/4576c546faa5e9581273b4377dc84dfcdbbbcfec)), closes [#1676](https://github.com/Jaal-Yantra-Textiles/v2/issues/1676) [#1676](https://github.com/Jaal-Yantra-Textiles/v2/issues/1676)
* **admin-mcp:** create_product_variant demanded an option value nothing could create ([#1896](https://github.com/Jaal-Yantra-Textiles/v2/issues/1896)) ([ffa48e1](https://github.com/Jaal-Yantra-Textiles/v2/commit/ffa48e15d02d80c07bc95e7361081cd46786bc32)), closes [#1893](https://github.com/Jaal-Yantra-Textiles/v2/issues/1893) [#1857](https://github.com/Jaal-Yantra-Textiles/v2/issues/1857)
* **admin-mcp:** disable partners and stores from the admin assistant ([#1861](https://github.com/Jaal-Yantra-Textiles/v2/issues/1861)) ([2a60865](https://github.com/Jaal-Yantra-Textiles/v2/commit/2a608651d0c5806aaa09285bb8d9002dee41c1e7))
* **consumption:** edit + retire a consumption log, with an ops audit row ([#1693](https://github.com/Jaal-Yantra-Textiles/v2/issues/1693)) ([45a1952](https://github.com/Jaal-Yantra-Textiles/v2/commit/45a195214008d4f21bcd13ba935dce5495d1ad6d))
* **designs:** edit an order's designs from a focus modal, with ordered-vs-delivered counting ([#1918](https://github.com/Jaal-Yantra-Textiles/v2/issues/1918)) ([#1945](https://github.com/Jaal-Yantra-Textiles/v2/issues/1945)) ([3c6fb74](https://github.com/Jaal-Yantra-Textiles/v2/commit/3c6fb7407565bbad2d7c50f96623131bb8edc8af)), closes [#1944](https://github.com/Jaal-Yantra-Textiles/v2/issues/1944) [#1937](https://github.com/Jaal-Yantra-Textiles/v2/issues/1937) [#1919](https://github.com/Jaal-Yantra-Textiles/v2/issues/1919) [#1943](https://github.com/Jaal-Yantra-Textiles/v2/issues/1943) [#1937](https://github.com/Jaal-Yantra-Textiles/v2/issues/1937) [#1919](https://github.com/Jaal-Yantra-Textiles/v2/issues/1919) [#1946](https://github.com/Jaal-Yantra-Textiles/v2/issues/1946) [#1919](https://github.com/Jaal-Yantra-Textiles/v2/issues/1919) [#29](https://github.com/Jaal-Yantra-Textiles/v2/issues/29)
* **shipping:** enable the DTDC domestic carrier in prod ([#1833](https://github.com/Jaal-Yantra-Textiles/v2/issues/1833)) ([92082ea](https://github.com/Jaal-Yantra-Textiles/v2/commit/92082eaede5046abd1c3cf9a995ec09498794d17)), closes [#1791](https://github.com/Jaal-Yantra-Textiles/v2/issues/1791) [#83](https://github.com/Jaal-Yantra-Textiles/v2/issues/83)
* id producers that were missing, and rejected runs that were invisible ([#1911](https://github.com/Jaal-Yantra-Textiles/v2/issues/1911), [#1912](https://github.com/Jaal-Yantra-Textiles/v2/issues/1912)) ([#1913](https://github.com/Jaal-Yantra-Textiles/v2/issues/1913)) ([ac67ce4](https://github.com/Jaal-Yantra-Textiles/v2/commit/ac67ce4770d083e897ee664486a1b5011a34e3e4)), closes [#1893](https://github.com/Jaal-Yantra-Textiles/v2/issues/1893) [#1622](https://github.com/Jaal-Yantra-Textiles/v2/issues/1622) [#1907](https://github.com/Jaal-Yantra-Textiles/v2/issues/1907) [#1854](https://github.com/Jaal-Yantra-Textiles/v2/issues/1854) [#1856](https://github.com/Jaal-Yantra-Textiles/v2/issues/1856) [#1857](https://github.com/Jaal-Yantra-Textiles/v2/issues/1857) [#1857](https://github.com/Jaal-Yantra-Textiles/v2/issues/1857)
* **census:** index name + equality facets so weaver filters stop full-corpus scans ([#1869](https://github.com/Jaal-Yantra-Textiles/v2/issues/1869)) ([dbf5816](https://github.com/Jaal-Yantra-Textiles/v2/commit/dbf5816eae0884199b5b9ec2a7691795d36826e6))
* **quotes:** introduce the partner in code before the quote email ([#1486](https://github.com/Jaal-Yantra-Textiles/v2/issues/1486)) ([#1750](https://github.com/Jaal-Yantra-Textiles/v2/issues/1750)) ([b66e6d7](https://github.com/Jaal-Yantra-Textiles/v2/commit/b66e6d71ef92515a5840eccaf6017a8ad2d10965))
* **designer-invite:** invite an email that is already a partner — identify them, don't re-register ([#1932](https://github.com/Jaal-Yantra-Textiles/v2/issues/1932)) ([faccef0](https://github.com/Jaal-Yantra-Textiles/v2/commit/faccef0dde25d70c6b9dbd0e41ad1cf1185bb074))
* **quotes:** keep the buyer's card, and let a quote be a draft ([#1446](https://github.com/Jaal-Yantra-Textiles/v2/issues/1446)) ([#1796](https://github.com/Jaal-Yantra-Textiles/v2/issues/1796)) ([cd8fffd](https://github.com/Jaal-Yantra-Textiles/v2/commit/cd8fffd58bb2bdf3ba8b5e89710ce882db157d0e)), closes [#1510](https://github.com/Jaal-Yantra-Textiles/v2/issues/1510)
* **textile:** lenient extraction schema + pacing knob + live progress bar ([#1736](https://github.com/Jaal-Yantra-Textiles/v2/issues/1736)) ([9f16daf](https://github.com/Jaal-Yantra-Textiles/v2/commit/9f16daf0c9c83b1a0ea7ca74fff05e6a25640018))
* **dtdc:** let the caller choose the service type, like every other carrier ([#1835](https://github.com/Jaal-Yantra-Textiles/v2/issues/1835)) ([b188d78](https://github.com/Jaal-Yantra-Textiles/v2/commit/b188d78175314ebd7a40aaf530e28c740726232f))
* **inventory-orders:** per-line extra cost, order tax, MCP create tool, and price pre-fill ([#1808](https://github.com/Jaal-Yantra-Textiles/v2/issues/1808)) ([67df8d7](https://github.com/Jaal-Yantra-Textiles/v2/commit/67df8d78134ab4ac49d60ab4241f27c2457df050))
* **design-chat:** photos first — drop images in, get a design with them on it ([#1691](https://github.com/Jaal-Yantra-Textiles/v2/issues/1691)) ([6f4f172](https://github.com/Jaal-Yantra-Textiles/v2/commit/6f4f172b70c5f5493fdf03c60e6953cc29fc8847)), closes [#1689](https://github.com/Jaal-Yantra-Textiles/v2/issues/1689)
* **checkout:** promo-code card, Express Checkout + Link elements, PayU label ([#1836](https://github.com/Jaal-Yantra-Textiles/v2/issues/1836)) ([b5a35e3](https://github.com/Jaal-Yantra-Textiles/v2/commit/b5a35e3762a78825a25eb7778108e94237815a48)), closes [nextjs-starter-medusa#36](https://github.com/nextjs-starter-medusa/issues/36)
* **people:** read ten ID cards as one paced, resumable batch ([#1816](https://github.com/Jaal-Yantra-Textiles/v2/issues/1816)) ([#1822](https://github.com/Jaal-Yantra-Textiles/v2/issues/1822)) ([d695deb](https://github.com/Jaal-Yantra-Textiles/v2/commit/d695deb64ff4105a3b57dcd51fd5902ff220c224)), closes [#1813](https://github.com/Jaal-Yantra-Textiles/v2/issues/1813) [#1742](https://github.com/Jaal-Yantra-Textiles/v2/issues/1742) [#1813](https://github.com/Jaal-Yantra-Textiles/v2/issues/1813) [#1737](https://github.com/Jaal-Yantra-Textiles/v2/issues/1737)
* **ai:** register Groq and BazaarLink as vision providers ([#1819](https://github.com/Jaal-Yantra-Textiles/v2/issues/1819)) ([#1825](https://github.com/Jaal-Yantra-Textiles/v2/issues/1825)) ([2df2f98](https://github.com/Jaal-Yantra-Textiles/v2/commit/2df2f984f6193dd04d3845475be4766b35dee261)), closes [#1813](https://github.com/Jaal-Yantra-Textiles/v2/issues/1813)
* **shipping:** register ShipGlobal as a fulfillment provider on prod ([#1709](https://github.com/Jaal-Yantra-Textiles/v2/issues/1709)) ([60809e0](https://github.com/Jaal-Yantra-Textiles/v2/commit/60809e0e5e78c4eff38281f3edd837d467ff8019)), closes [#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439)
* **payments:** report completed runs that nobody ever priced ([#1712](https://github.com/Jaal-Yantra-Textiles/v2/issues/1712)) ([#1734](https://github.com/Jaal-Yantra-Textiles/v2/issues/1734)) ([0304a33](https://github.com/Jaal-Yantra-Textiles/v2/commit/0304a334c883d4d508b936abc8e4ca1c74abd0ee)), closes [#1554](https://github.com/Jaal-Yantra-Textiles/v2/issues/1554) [#1606](https://github.com/Jaal-Yantra-Textiles/v2/issues/1606)
* **textile:** resolve vision providers from admin-configured platforms ([#1719](https://github.com/Jaal-Yantra-Textiles/v2/issues/1719)) ([2e8c8a2](https://github.com/Jaal-Yantra-Textiles/v2/commit/2e8c8a2a35ad8c2279e80dbcac3b7b589e3a7f87))
* **textile:** resume a folder extraction a deploy killed mid-loop ([#1743](https://github.com/Jaal-Yantra-Textiles/v2/issues/1743)) ([c6eacaa](https://github.com/Jaal-Yantra-Textiles/v2/commit/c6eacaad42e2fff6458990d1701e6125dc4502d0)), closes [#1742](https://github.com/Jaal-Yantra-Textiles/v2/issues/1742)
* **production-runs:** review what completed runs produced, in bulk ([#1805](https://github.com/Jaal-Yantra-Textiles/v2/issues/1805)) ([#1809](https://github.com/Jaal-Yantra-Textiles/v2/issues/1809)) ([0fe3ea7](https://github.com/Jaal-Yantra-Textiles/v2/commit/0fe3ea76a468a7c82b8b8c452d8fd1bc7a1a3244))
* **admin:** show partner name with item-line tooltip on the inventory orders list ([#1797](https://github.com/Jaal-Yantra-Textiles/v2/issues/1797)) ([5ecec11](https://github.com/Jaal-Yantra-Textiles/v2/commit/5ecec112bdb318d98233bc78e1da540ec490e469))
* **persons:** sticky URL filters + drop inline weaver reveal ([#1852](https://github.com/Jaal-Yantra-Textiles/v2/issues/1852)) ([8ec1f5b](https://github.com/Jaal-Yantra-Textiles/v2/commit/8ec1f5bcbc2bcbb9a46b0f256017981fe83dfec3))
* **textile:** surface per-media textile analysis in the media folder UI ([#1724](https://github.com/Jaal-Yantra-Textiles/v2/issues/1724)) ([a826f8a](https://github.com/Jaal-Yantra-Textiles/v2/commit/a826f8aa35abac9c6df55dc343853030016faf9d))
* **payments:** tell an order about money that moved, and about what is not goods ([#1737](https://github.com/Jaal-Yantra-Textiles/v2/issues/1737)) ([#1738](https://github.com/Jaal-Yantra-Textiles/v2/issues/1738)) ([a5edabc](https://github.com/Jaal-Yantra-Textiles/v2/commit/a5edabcfbd121692ac21187fc13a3224b8b56028)), closes [#1612](https://github.com/Jaal-Yantra-Textiles/v2/issues/1612) [#1557](https://github.com/Jaal-Yantra-Textiles/v2/issues/1557) [#1596](https://github.com/Jaal-Yantra-Textiles/v2/issues/1596) [#1559](https://github.com/Jaal-Yantra-Textiles/v2/issues/1559) [#1616](https://github.com/Jaal-Yantra-Textiles/v2/issues/1616)
* **admin:** textile library thumbnail grid + inline edit modal ([#1827](https://github.com/Jaal-Yantra-Textiles/v2/issues/1827)) ([4fdba2d](https://github.com/Jaal-Yantra-Textiles/v2/commit/4fdba2dee7d6c6558433f6e5af80551e1bf269c9))
* **admin-mcp:** the assistant can file a partner's capabilities and onboarding questionnaire ([#1880](https://github.com/Jaal-Yantra-Textiles/v2/issues/1880)) ([3c5efaf](https://github.com/Jaal-Yantra-Textiles/v2/commit/3c5efaf5036ead79a33e04731d12f3d92a8c8a74)), closes [#1531](https://github.com/Jaal-Yantra-Textiles/v2/issues/1531) [#648](https://github.com/Jaal-Yantra-Textiles/v2/issues/648)
* **admin:** the content and marketing spines ([#1855](https://github.com/Jaal-Yantra-Textiles/v2/issues/1855)) ([#1860](https://github.com/Jaal-Yantra-Textiles/v2/issues/1860)) ([eb33c23](https://github.com/Jaal-Yantra-Textiles/v2/commit/eb33c232d244f25e394831d941333866a6d77d76))
* **admin:** the design graph's forms, working inside the graph ([#1847](https://github.com/Jaal-Yantra-Textiles/v2/issues/1847)) ([#1853](https://github.com/Jaal-Yantra-Textiles/v2/issues/1853)) ([a96fd4a](https://github.com/Jaal-Yantra-Textiles/v2/commit/a96fd4a0bc17eb4d6b93d84e1c83a15af5c96bc8))
* **admin:** the design page collapses behind its graph ([#1856](https://github.com/Jaal-Yantra-Textiles/v2/issues/1856)) ([#1859](https://github.com/Jaal-Yantra-Textiles/v2/issues/1859)) ([a7ca0c3](https://github.com/Jaal-Yantra-Textiles/v2/commit/a7ca0c30bfbbe820b39ccacabba2b6b30f562f91))
* **admin:** the design spine as a graph, including the edges that are missing ([#1848](https://github.com/Jaal-Yantra-Textiles/v2/issues/1848)) ([e74a62f](https://github.com/Jaal-Yantra-Textiles/v2/commit/e74a62f9bca4aa26768479ce21a2e25ea9af9000)), closes [#1847](https://github.com/Jaal-Yantra-Textiles/v2/issues/1847) [#1847](https://github.com/Jaal-Yantra-Textiles/v2/issues/1847) [#1847](https://github.com/Jaal-Yantra-Textiles/v2/issues/1847) [#1847](https://github.com/Jaal-Yantra-Textiles/v2/issues/1847) [#1847](https://github.com/Jaal-Yantra-Textiles/v2/issues/1847) [#1847](https://github.com/Jaal-Yantra-Textiles/v2/issues/1847) [#1847](https://github.com/Jaal-Yantra-Textiles/v2/issues/1847)
* **admin:** the draft quote UI — a draft-order page, not a wizard ([#1798](https://github.com/Jaal-Yantra-Textiles/v2/issues/1798)) ([a101022](https://github.com/Jaal-Yantra-Textiles/v2/commit/a1010221da117f219277722243340e45012483ce)), closes [#1501](https://github.com/Jaal-Yantra-Textiles/v2/issues/1501)
* **admin:** the graph opens in Desk, gets its first cohort board, and stops leaving dangling links behind ([#1862](https://github.com/Jaal-Yantra-Textiles/v2/issues/1862)) ([4a88df0](https://github.com/Jaal-Yantra-Textiles/v2/commit/4a88df08ec8231c591d8ec0c58419cc4d05ebffc)), closes [#1856](https://github.com/Jaal-Yantra-Textiles/v2/issues/1856) [#1859](https://github.com/Jaal-Yantra-Textiles/v2/issues/1859) [#1857](https://github.com/Jaal-Yantra-Textiles/v2/issues/1857) [#1857](https://github.com/Jaal-Yantra-Textiles/v2/issues/1857) [#1857](https://github.com/Jaal-Yantra-Textiles/v2/issues/1857) [#1857](https://github.com/Jaal-Yantra-Textiles/v2/issues/1857) [#1857](https://github.com/Jaal-Yantra-Textiles/v2/issues/1857) [#1857](https://github.com/Jaal-Yantra-Textiles/v2/issues/1857) [#1856](https://github.com/Jaal-Yantra-Textiles/v2/issues/1856) [#1847](https://github.com/Jaal-Yantra-Textiles/v2/issues/1847)
* **admin:** the graph replaces the Tasks and Partners cards ([#1847](https://github.com/Jaal-Yantra-Textiles/v2/issues/1847) step 3) ([#1854](https://github.com/Jaal-Yantra-Textiles/v2/issues/1854)) ([e8b7fc6](https://github.com/Jaal-Yantra-Textiles/v2/commit/e8b7fc6561a1540a84f19326a099721fe2276b1c)), closes [#1853](https://github.com/Jaal-Yantra-Textiles/v2/issues/1853)
* **admin:** the graph's nodes get members, a remove path, a viewport — and a second spine ([#1847](https://github.com/Jaal-Yantra-Textiles/v2/issues/1847)) ([#1858](https://github.com/Jaal-Yantra-Textiles/v2/issues/1858)) ([89ec8b5](https://github.com/Jaal-Yantra-Textiles/v2/commit/89ec8b5e52ced2693ba7759f7741896d9180834d)), closes [#1803](https://github.com/Jaal-Yantra-Textiles/v2/issues/1803)
* **people:** the ID-card batch tells the partner it finished ([#1816](https://github.com/Jaal-Yantra-Textiles/v2/issues/1816)) ([#1831](https://github.com/Jaal-Yantra-Textiles/v2/issues/1831)) ([a8eb744](https://github.com/Jaal-Yantra-Textiles/v2/commit/a8eb744292835a4c077214e52e72b91eac4e6351)), closes [#1742](https://github.com/Jaal-Yantra-Textiles/v2/issues/1742)
* **admin-mcp:** the MCP could record a partner order but never commission one ([#1909](https://github.com/Jaal-Yantra-Textiles/v2/issues/1909)) ([#1910](https://github.com/Jaal-Yantra-Textiles/v2/issues/1910)) ([391861a](https://github.com/Jaal-Yantra-Textiles/v2/commit/391861a6d4f3a1226c901b37ad6d1768ed4df137)), closes [#1737](https://github.com/Jaal-Yantra-Textiles/v2/issues/1737) [#790](https://github.com/Jaal-Yantra-Textiles/v2/issues/790) [#1907](https://github.com/Jaal-Yantra-Textiles/v2/issues/1907)
* **mcp:** the partner money surface — ledger, payable work/goods, credits, settlement ([#1712](https://github.com/Jaal-Yantra-Textiles/v2/issues/1712)) ([#1718](https://github.com/Jaal-Yantra-Textiles/v2/issues/1718)) ([b5aa560](https://github.com/Jaal-Yantra-Textiles/v2/commit/b5aa560031e1e47a9e3f9ab0399903a7fea7888e))
* **tasks:** the Photo Shoot category, its templates, and an MCP door to make more ([#1920](https://github.com/Jaal-Yantra-Textiles/v2/issues/1920)) ([#1938](https://github.com/Jaal-Yantra-Textiles/v2/issues/1938)) ([f8dd22a](https://github.com/Jaal-Yantra-Textiles/v2/commit/f8dd22ab3a510f902688d6fc46d84bf4256dcd80))
* **pricing:** the platform's economic policy is a table you can read, not five constants in four files ([#1939](https://github.com/Jaal-Yantra-Textiles/v2/issues/1939)) ([#1942](https://github.com/Jaal-Yantra-Textiles/v2/issues/1942)) ([1126701](https://github.com/Jaal-Yantra-Textiles/v2/commit/1126701f3e10714da34cc264f3e9405f26f2c14d)), closes [#1938](https://github.com/Jaal-Yantra-Textiles/v2/issues/1938)
* **admin-mcp:** the registry asked for a stock_location_id it gave no way to find ([#1893](https://github.com/Jaal-Yantra-Textiles/v2/issues/1893)) ([9823488](https://github.com/Jaal-Yantra-Textiles/v2/commit/9823488908093fab5328e501230030c45249c2da))
* **admin-mcp:** the review queue had no tool, a design's products had no reader, and the product was called "Custom" ([#1903](https://github.com/Jaal-Yantra-Textiles/v2/issues/1903)) ([cb00e1f](https://github.com/Jaal-Yantra-Textiles/v2/commit/cb00e1fd0ea7208bc69a023ea089486866b330ad)), closes [#1805](https://github.com/Jaal-Yantra-Textiles/v2/issues/1805) [#1900](https://github.com/Jaal-Yantra-Textiles/v2/issues/1900) [#1874](https://github.com/Jaal-Yantra-Textiles/v2/issues/1874)
* **admin-mcp:** the three writes the MCP could not do, and a ledger that dropped what it recorded ([#1889](https://github.com/Jaal-Yantra-Textiles/v2/issues/1889)) ([fa260de](https://github.com/Jaal-Yantra-Textiles/v2/commit/fa260defe48a56d86b14dd5e018d3accebf695ab)), closes [#844](https://github.com/Jaal-Yantra-Textiles/v2/issues/844) [#1348](https://github.com/Jaal-Yantra-Textiles/v2/issues/1348)
* **census:** weaver detail view + full state filter ([#1846](https://github.com/Jaal-Yantra-Textiles/v2/issues/1846)) ([e2c3c17](https://github.com/Jaal-Yantra-Textiles/v2/commit/e2c3c17b5f2b1646870dacb4e70900d2e92d0746))
* **census:** weaver edits/changes in Hyperbee + read-time correction merge ([#1864](https://github.com/Jaal-Yantra-Textiles/v2/issues/1864)) ([439528f](https://github.com/Jaal-Yantra-Textiles/v2/commit/439528f8013f08ebd5734aead59c0d9a7eafc297))
* **census:** weavers in admin persons search + MFA-gated PII unmask ([#1845](https://github.com/Jaal-Yantra-Textiles/v2/issues/1845)) ([f340fdd](https://github.com/Jaal-Yantra-Textiles/v2/commit/f340fdda940fa0cfa11579cd89120c442cfe14aa))

## [13.130.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.130.0...v13.130.1) (2026-08-31)


### Bug Fixes

* **quotes:** make a design quotable at all — catalogue, typed weight, and the enum that refused it ([#1683](https://github.com/Jaal-Yantra-Textiles/v2/issues/1683)) ([#1684](https://github.com/Jaal-Yantra-Textiles/v2/issues/1684)) ([4e9677a](https://github.com/Jaal-Yantra-Textiles/v2/commit/4e9677a024890fc20e9ede201d0f02798df34484)), closes [#1419](https://github.com/Jaal-Yantra-Textiles/v2/issues/1419)

# [13.130.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.129.0...v13.130.0) (2026-08-31)


### Features

* **payments:** bound a run's FIRST payment claim, and let a run declare no agreed quantity ([#1676](https://github.com/Jaal-Yantra-Textiles/v2/issues/1676)) ([#1682](https://github.com/Jaal-Yantra-Textiles/v2/issues/1682)) ([796d07b](https://github.com/Jaal-Yantra-Textiles/v2/commit/796d07b3a081ad444d08b49387a56c90433a4daf)), closes [#1616](https://github.com/Jaal-Yantra-Textiles/v2/issues/1616) [#1596](https://github.com/Jaal-Yantra-Textiles/v2/issues/1596) [#1596](https://github.com/Jaal-Yantra-Textiles/v2/issues/1596) [#1679](https://github.com/Jaal-Yantra-Textiles/v2/issues/1679) [#1679](https://github.com/Jaal-Yantra-Textiles/v2/issues/1679) [#1616](https://github.com/Jaal-Yantra-Textiles/v2/issues/1616)
* **shipping:** finish DHL Express provider against the OpenAPI spec ([#1653](https://github.com/Jaal-Yantra-Textiles/v2/issues/1653)) ([98f16c0](https://github.com/Jaal-Yantra-Textiles/v2/commit/98f16c0549fa953062ef795ce2011ce507b38841)), closes [#1641](https://github.com/Jaal-Yantra-Textiles/v2/issues/1641)
* **stats:** wire window_days into metric_sections and expose real graph entities ([#1681](https://github.com/Jaal-Yantra-Textiles/v2/issues/1681)) ([e3a6449](https://github.com/Jaal-Yantra-Textiles/v2/commit/e3a64490e9f2a71930e5b8755dddb0c8384b1b75))

# [13.129.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.128.0...v13.129.0) (2026-08-30)


### Features

* **payments:** draft a payout when a completed run is priced, not only when it completes ([#1596](https://github.com/Jaal-Yantra-Textiles/v2/issues/1596)) ([#1680](https://github.com/Jaal-Yantra-Textiles/v2/issues/1680)) ([a79410c](https://github.com/Jaal-Yantra-Textiles/v2/commit/a79410ccc0e251d5b0c94b44994b61b6bda6a22f)), closes [#1565](https://github.com/Jaal-Yantra-Textiles/v2/issues/1565) [#456](https://github.com/Jaal-Yantra-Textiles/v2/issues/456)

# [13.128.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.127.0...v13.128.0) (2026-08-30)


### Bug Fixes

* **mcp:** surface stats-panel 400 details and make metric_sections AOV resolvable ([#1678](https://github.com/Jaal-Yantra-Textiles/v2/issues/1678)) ([9f9f185](https://github.com/Jaal-Yantra-Textiles/v2/commit/9f9f1850beeea6a6f1faa7aa1b7ebef0721db666))


### Features

* **payments:** short-close UI, payable runs as a grid, and inventory orders on the payout screen ([#1679](https://github.com/Jaal-Yantra-Textiles/v2/issues/1679)) ([5b1508c](https://github.com/Jaal-Yantra-Textiles/v2/commit/5b1508c814aa3468cf3058f8ca3daac23b063e35)), closes [#1677](https://github.com/Jaal-Yantra-Textiles/v2/issues/1677) [#1671](https://github.com/Jaal-Yantra-Textiles/v2/issues/1671) [#1612](https://github.com/Jaal-Yantra-Textiles/v2/issues/1612) [#1612](https://github.com/Jaal-Yantra-Textiles/v2/issues/1612) [#1617](https://github.com/Jaal-Yantra-Textiles/v2/issues/1617)

# [13.127.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.126.0...v13.127.0) (2026-08-30)


### Bug Fixes

* **inventory:** Create did nothing because native validation rejected the blank rows the form seeds ([#1671](https://github.com/Jaal-Yantra-Textiles/v2/issues/1671)) ([#1673](https://github.com/Jaal-Yantra-Textiles/v2/issues/1673)) ([b1eafbd](https://github.com/Jaal-Yantra-Textiles/v2/commit/b1eafbdd661d300c77ec3f7a9b5fbc45954ca82b))
* **inventory:** name the product on a finished-goods order line, not just its variant ([#1662](https://github.com/Jaal-Yantra-Textiles/v2/issues/1662)) ([#1668](https://github.com/Jaal-Yantra-Textiles/v2/issues/1668)) ([5e96829](https://github.com/Jaal-Yantra-Textiles/v2/commit/5e96829be33c3d33b53c3075ff68e0d61d5ac173))


### Features

* **stats:** dynamic metric_sections operation + seeded public Platform Stats panel ([#1672](https://github.com/Jaal-Yantra-Textiles/v2/issues/1672)) ([5d132f7](https://github.com/Jaal-Yantra-Textiles/v2/commit/5d132f7505ff7ca75567d43910bb983962b8d33c))
* **production-runs:** short-close a run, explicitly and on a 30-day counter ([#1596](https://github.com/Jaal-Yantra-Textiles/v2/issues/1596)) ([#1677](https://github.com/Jaal-Yantra-Textiles/v2/issues/1677)) ([d71bbc6](https://github.com/Jaal-Yantra-Textiles/v2/commit/d71bbc6e95af93c84376f331413c438a0b082d2b)), closes [#1557](https://github.com/Jaal-Yantra-Textiles/v2/issues/1557)
* **payments:** stop refusing a second claim on a design the run guard can settle ([#1596](https://github.com/Jaal-Yantra-Textiles/v2/issues/1596)) ([#1674](https://github.com/Jaal-Yantra-Textiles/v2/issues/1674)) ([e1c7e0a](https://github.com/Jaal-Yantra-Textiles/v2/commit/e1c7e0a0f7f7dc39bdae10755bb15733a26fb87e)), closes [#1557](https://github.com/Jaal-Yantra-Textiles/v2/issues/1557) [#1565](https://github.com/Jaal-Yantra-Textiles/v2/issues/1565) [#1665](https://github.com/Jaal-Yantra-Textiles/v2/issues/1665) [#1665](https://github.com/Jaal-Yantra-Textiles/v2/issues/1665)
* **medias:** visible-first textile extraction and rate-limited folder-wide feature extraction ([#1666](https://github.com/Jaal-Yantra-Textiles/v2/issues/1666)) ([479b67f](https://github.com/Jaal-Yantra-Textiles/v2/commit/479b67fe868d022cd7596d95296de41cd5092f1c))

# [13.126.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.125.0...v13.126.0) (2026-08-30)


### Bug Fixes

* **admin:** the DataGrid stole focus and keystrokes from elements it did not own ([#1654](https://github.com/Jaal-Yantra-Textiles/v2/issues/1654)) ([#1664](https://github.com/Jaal-Yantra-Textiles/v2/issues/1664)) ([4c9e2d9](https://github.com/Jaal-Yantra-Textiles/v2/commit/4c9e2d9621d9ec561def18a9462a369b2addbe10)), closes [#836](https://github.com/Jaal-Yantra-Textiles/v2/issues/836) [pre-#836](https://github.com/pre-/issues/836)


### Features

* **inventory:** buy finished fabric and finished goods, not just raw material ([#1662](https://github.com/Jaal-Yantra-Textiles/v2/issues/1662)) ([#1663](https://github.com/Jaal-Yantra-Textiles/v2/issues/1663)) ([809eec0](https://github.com/Jaal-Yantra-Textiles/v2/commit/809eec07e5325c7237f98fed91cc555ddfaf09e0)), closes [#817](https://github.com/Jaal-Yantra-Textiles/v2/issues/817) [#1613](https://github.com/Jaal-Yantra-Textiles/v2/issues/1613) [#1667](https://github.com/Jaal-Yantra-Textiles/v2/issues/1667)
* **payments:** claim a production run by QUANTITY, not as a boolean ([#1596](https://github.com/Jaal-Yantra-Textiles/v2/issues/1596)) ([#1665](https://github.com/Jaal-Yantra-Textiles/v2/issues/1665)) ([8433304](https://github.com/Jaal-Yantra-Textiles/v2/commit/8433304c3227d908fa6100c0b092f49db13c91fe)), closes [#1617](https://github.com/Jaal-Yantra-Textiles/v2/issues/1617) [#79](https://github.com/Jaal-Yantra-Textiles/v2/issues/79) [#1621](https://github.com/Jaal-Yantra-Textiles/v2/issues/1621)

# [13.125.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.124.0...v13.125.0) (2026-08-29)


### Bug Fixes

* **inventory:** a cancel reversed only the LAST partner submission ([#1613](https://github.com/Jaal-Yantra-Textiles/v2/issues/1613)) ([#1659](https://github.com/Jaal-Yantra-Textiles/v2/issues/1659)) ([3bfd652](https://github.com/Jaal-Yantra-Textiles/v2/commit/3bfd6521bdebbd0c61fac25f56eeec9589dafb55))


### Features

* **payments:** let a human create a per-piece breakdown ([#1596](https://github.com/Jaal-Yantra-Textiles/v2/issues/1596)) ([#1660](https://github.com/Jaal-Yantra-Textiles/v2/issues/1660)) ([a8bf18a](https://github.com/Jaal-Yantra-Textiles/v2/commit/a8bf18a91ee5177e192e711a56b833a14440286b)), closes [#1645](https://github.com/Jaal-Yantra-Textiles/v2/issues/1645)
* **ops:** recover the material identity pre-[#817](https://github.com/Jaal-Yantra-Textiles/v2/issues/817) order lines never got ([#1613](https://github.com/Jaal-Yantra-Textiles/v2/issues/1613)) ([#1661](https://github.com/Jaal-Yantra-Textiles/v2/issues/1661)) ([f1efd6a](https://github.com/Jaal-Yantra-Textiles/v2/commit/f1efd6a244ebbeb4916720a71e2ab11c90041fbd))

# [13.124.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.123.1...v13.124.0) (2026-08-29)


### Bug Fixes

* **ops:** a line with no receipts arrives as ONE all-null row, not zero ([#1613](https://github.com/Jaal-Yantra-Textiles/v2/issues/1613)) ([4dd0f12](https://github.com/Jaal-Yantra-Textiles/v2/commit/4dd0f1203305d97748ebf2b4448b80e6066e7a5b))
* **ops:** restore the fractional receipts an integer column rounded away ([#1613](https://github.com/Jaal-Yantra-Textiles/v2/issues/1613), [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342)) ([#1656](https://github.com/Jaal-Yantra-Textiles/v2/issues/1656)) ([87ef3c4](https://github.com/Jaal-Yantra-Textiles/v2/commit/87ef3c4bd6dff44b52ba05856c8dc967dfad873e)), closes [#1655](https://github.com/Jaal-Yantra-Textiles/v2/issues/1655)


### Features

* **payments:** an inventory order can be paid in tranches ([#1617](https://github.com/Jaal-Yantra-Textiles/v2/issues/1617)) ([#1652](https://github.com/Jaal-Yantra-Textiles/v2/issues/1652)) ([2857d8e](https://github.com/Jaal-Yantra-Textiles/v2/commit/2857d8ebddef72599b955a4a187f2630f2d4f851))
* **ops:** report where the two records of a delivery disagree ([#1613](https://github.com/Jaal-Yantra-Textiles/v2/issues/1613)) ([#1655](https://github.com/Jaal-Yantra-Textiles/v2/issues/1655)) ([0c5940a](https://github.com/Jaal-Yantra-Textiles/v2/commit/0c5940a68a5884593bcf66a9996ec92a9f67911a))

## [13.123.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.123.0...v13.123.1) (2026-08-29)


### Bug Fixes

* **crm:** the contact picker held the first 100 of 234 — and the board hid the rest ([#1552](https://github.com/Jaal-Yantra-Textiles/v2/issues/1552)) ([#1650](https://github.com/Jaal-Yantra-Textiles/v2/issues/1650)) ([3e7e1db](https://github.com/Jaal-Yantra-Textiles/v2/commit/3e7e1dbac6037179eb998de8a2039378f2906d14))

# [13.123.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.122.0...v13.123.0) (2026-08-29)


### Bug Fixes

* **crm:** an in-memory store per worker — the file lock made two specs mutually exclusive ([#1648](https://github.com/Jaal-Yantra-Textiles/v2/issues/1648)) ([#1649](https://github.com/Jaal-Yantra-Textiles/v2/issues/1649)) ([d4c64e3](https://github.com/Jaal-Yantra-Textiles/v2/commit/d4c64e3eeee40e3d297e3d44ba74cbf4b2fed152)), closes [#1646](https://github.com/Jaal-Yantra-Textiles/v2/issues/1646) [#1647](https://github.com/Jaal-Yantra-Textiles/v2/issues/1647)


### Features

* **payments:** one partner ledger over both money records ([#1612](https://github.com/Jaal-Yantra-Textiles/v2/issues/1612)) ([#1643](https://github.com/Jaal-Yantra-Textiles/v2/issues/1643)) ([7840131](https://github.com/Jaal-Yantra-Textiles/v2/commit/7840131aeb69b960a560b266a418e21705553465)), closes [#1638](https://github.com/Jaal-Yantra-Textiles/v2/issues/1638) [#1621](https://github.com/Jaal-Yantra-Textiles/v2/issues/1621) [#1638](https://github.com/Jaal-Yantra-Textiles/v2/issues/1638)
* **crm:** open a deal — the pipeline board could only ever be empty ([#1552](https://github.com/Jaal-Yantra-Textiles/v2/issues/1552)) ([#1647](https://github.com/Jaal-Yantra-Textiles/v2/issues/1647)) ([ad56ecf](https://github.com/Jaal-Yantra-Textiles/v2/commit/ad56ecff908e55d9bba027543fcb2a88c0ab86e8))
* **payments:** per-piece prices on a payout line ([#1596](https://github.com/Jaal-Yantra-Textiles/v2/issues/1596)) ([#1645](https://github.com/Jaal-Yantra-Textiles/v2/issues/1645)) ([9160366](https://github.com/Jaal-Yantra-Textiles/v2/commit/9160366a84aabb74db92a027a2ac13d22d54dd61)), closes [#1637](https://github.com/Jaal-Yantra-Textiles/v2/issues/1637) [#1557](https://github.com/Jaal-Yantra-Textiles/v2/issues/1557) [#1614](https://github.com/Jaal-Yantra-Textiles/v2/issues/1614) [#1616](https://github.com/Jaal-Yantra-Textiles/v2/issues/1616)
* **crm:** sort the CRM lists by date, at all three ends ([#1551](https://github.com/Jaal-Yantra-Textiles/v2/issues/1551)) ([#1646](https://github.com/Jaal-Yantra-Textiles/v2/issues/1646)) ([94774b1](https://github.com/Jaal-Yantra-Textiles/v2/commit/94774b1ad6aeab2676fb0122f5deb3786dd13e99))
* **shipping:** surface carrier, AWB and pickup on the run's transfers ([#1553](https://github.com/Jaal-Yantra-Textiles/v2/issues/1553)) ([#1644](https://github.com/Jaal-Yantra-Textiles/v2/issues/1644)) ([d956a50](https://github.com/Jaal-Yantra-Textiles/v2/commit/d956a5071322c5170fc746d266014a66cc9c72b4)), closes [#891](https://github.com/Jaal-Yantra-Textiles/v2/issues/891) [#1643](https://github.com/Jaal-Yantra-Textiles/v2/issues/1643)

# [13.122.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.121.0...v13.122.0) (2026-08-29)


### Features

* **shipping:** DHL Express API — serviceability, landed cost, customs shipment ([#1640](https://github.com/Jaal-Yantra-Textiles/v2/issues/1640)) ([5460795](https://github.com/Jaal-Yantra-Textiles/v2/commit/5460795a3226832141f07b4b83b23ce6d678cdf3))

# [13.121.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.120.0...v13.121.0) (2026-08-29)


### Bug Fixes

* **quotes,shipping:** type a weight for an unweighable line, and never COD an international shipment ([#1642](https://github.com/Jaal-Yantra-Textiles/v2/issues/1642)) ([648654f](https://github.com/Jaal-Yantra-Textiles/v2/commit/648654fd4e057cc5c049545352b047b275c0f080)), closes [#1430](https://github.com/Jaal-Yantra-Textiles/v2/issues/1430) [#1583](https://github.com/Jaal-Yantra-Textiles/v2/issues/1583)


### Features

* **payments:** a payout is a submission with a linked method, and `Paid` means settled ([#1636](https://github.com/Jaal-Yantra-Textiles/v2/issues/1636), [#1639](https://github.com/Jaal-Yantra-Textiles/v2/issues/1639)) ([#1638](https://github.com/Jaal-Yantra-Textiles/v2/issues/1638)) ([e42c35a](https://github.com/Jaal-Yantra-Textiles/v2/commit/e42c35a9071bcf33b310ae0f6193051487886c51)), closes [#1625](https://github.com/Jaal-Yantra-Textiles/v2/issues/1625)
* **shipping:** add DTDC fulfillment provider plugin ([#1583](https://github.com/Jaal-Yantra-Textiles/v2/issues/1583)) ([b564b66](https://github.com/Jaal-Yantra-Textiles/v2/commit/b564b66cd9465763fcc8b3037c129b43fcc83cca))

# [13.120.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.119.0...v13.120.0) (2026-08-28)


### Bug Fixes

* **payments:** a `total` run bills the agreed total, not a re-derived rate ([#1596](https://github.com/Jaal-Yantra-Textiles/v2/issues/1596)) ([#1637](https://github.com/Jaal-Yantra-Textiles/v2/issues/1637)) ([9b1e16a](https://github.com/Jaal-Yantra-Textiles/v2/commit/9b1e16a5854fab28acc5ba63e4625a859a13f310))
* **payments:** let a payout's note be corrected ([#1611](https://github.com/Jaal-Yantra-Textiles/v2/issues/1611)) ([#1631](https://github.com/Jaal-Yantra-Textiles/v2/issues/1631)) ([24f12a1](https://github.com/Jaal-Yantra-Textiles/v2/commit/24f12a1b58050d046a12361e35d2a750735f1750)), closes [#1621](https://github.com/Jaal-Yantra-Textiles/v2/issues/1621)
* **payments:** price a payout line from the RUN it names, not the design's estimate ([#1616](https://github.com/Jaal-Yantra-Textiles/v2/issues/1616)) ([#1627](https://github.com/Jaal-Yantra-Textiles/v2/issues/1627)) ([23f8011](https://github.com/Jaal-Yantra-Textiles/v2/commit/23f8011d0be4b8ad76d52de3826aee5088bdd74d)), closes [#456](https://github.com/Jaal-Yantra-Textiles/v2/issues/456)
* **consumption:** reconcile product-anchored logs instead of dropping them ([#1619](https://github.com/Jaal-Yantra-Textiles/v2/issues/1619)) ([#1630](https://github.com/Jaal-Yantra-Textiles/v2/issues/1630)) ([acc2a27](https://github.com/Jaal-Yantra-Textiles/v2/commit/acc2a2709dade4e77c8e89a83f684b79de41c86f)), closes [#1618](https://github.com/Jaal-Yantra-Textiles/v2/issues/1618) [#1559](https://github.com/Jaal-Yantra-Textiles/v2/issues/1559) [#1600](https://github.com/Jaal-Yantra-Textiles/v2/issues/1600)
* **assistant-context:** rename the migration that PROD silently skipped ([#1635](https://github.com/Jaal-Yantra-Textiles/v2/issues/1635)) ([994f26f](https://github.com/Jaal-Yantra-Textiles/v2/commit/994f26fc2e40e1f5bddf97762f29e75a7ed6b5e6)), closes [#1612](https://github.com/Jaal-Yantra-Textiles/v2/issues/1612) [#1614](https://github.com/Jaal-Yantra-Textiles/v2/issues/1614) [#1623](https://github.com/Jaal-Yantra-Textiles/v2/issues/1623) [#1623](https://github.com/Jaal-Yantra-Textiles/v2/issues/1623) [#1623](https://github.com/Jaal-Yantra-Textiles/v2/issues/1623) [#1628](https://github.com/Jaal-Yantra-Textiles/v2/issues/1628)
* **ops:** resolve a payout's payment from the reconciliation COLUMN ([#1622](https://github.com/Jaal-Yantra-Textiles/v2/issues/1622)) ([#1634](https://github.com/Jaal-Yantra-Textiles/v2/issues/1634)) ([5755802](https://github.com/Jaal-Yantra-Textiles/v2/commit/575580208ef152604608dab7f3871df4372131fc)), closes [#1632](https://github.com/Jaal-Yantra-Textiles/v2/issues/1632)
* **ops:** the link backfill reported ignorance as "no payment" ([#1622](https://github.com/Jaal-Yantra-Textiles/v2/issues/1622)) ([#1632](https://github.com/Jaal-Yantra-Textiles/v2/issues/1632)) ([b2039e5](https://github.com/Jaal-Yantra-Textiles/v2/commit/b2039e50344ad3b0e4d9fde9e366ea4fbccd5015)), closes [#1557](https://github.com/Jaal-Yantra-Textiles/v2/issues/1557) [#1565](https://github.com/Jaal-Yantra-Textiles/v2/issues/1565)
* **payments:** unbreak the deploy — resolve(LOGGER) is `unknown` in 2.19 ([#1633](https://github.com/Jaal-Yantra-Textiles/v2/issues/1633)) ([9960e48](https://github.com/Jaal-Yantra-Textiles/v2/commit/9960e482519a990037dab21d66416e3b5ca2ffe6)), closes [#1621](https://github.com/Jaal-Yantra-Textiles/v2/issues/1621) [#1631](https://github.com/Jaal-Yantra-Textiles/v2/issues/1631) [#1632](https://github.com/Jaal-Yantra-Textiles/v2/issues/1632)


### Features

* **payments:** filter payouts by partner and status, and stop showing ULIDs ([#1622](https://github.com/Jaal-Yantra-Textiles/v2/issues/1622)) ([#1629](https://github.com/Jaal-Yantra-Textiles/v2/issues/1629)) ([11fc12c](https://github.com/Jaal-Yantra-Textiles/v2/commit/11fc12c16a71d7869be89956599deb51e917d064)), closes [#1621](https://github.com/Jaal-Yantra-Textiles/v2/issues/1621)
* **ops:** link the payouts approved before the edge existed to their inventory orders ([#1622](https://github.com/Jaal-Yantra-Textiles/v2/issues/1622)) ([#1626](https://github.com/Jaal-Yantra-Textiles/v2/issues/1626)) ([3941a68](https://github.com/Jaal-Yantra-Textiles/v2/commit/3941a686c8ccb600d2ff0f50383e3da5855df723)), closes [#1621](https://github.com/Jaal-Yantra-Textiles/v2/issues/1621)
* **payments:** payouts visible from the order, run and partner they paid for ([#1622](https://github.com/Jaal-Yantra-Textiles/v2/issues/1622)) ([#1625](https://github.com/Jaal-Yantra-Textiles/v2/issues/1625)) ([cd83eb5](https://github.com/Jaal-Yantra-Textiles/v2/commit/cd83eb5a4f235321e0a459b398addbc53c6fb801)), closes [#1621](https://github.com/Jaal-Yantra-Textiles/v2/issues/1621) [#1621](https://github.com/Jaal-Yantra-Textiles/v2/issues/1621) [#1598](https://github.com/Jaal-Yantra-Textiles/v2/issues/1598) [#79](https://github.com/Jaal-Yantra-Textiles/v2/issues/79) [#1614](https://github.com/Jaal-Yantra-Textiles/v2/issues/1614) [#1621](https://github.com/Jaal-Yantra-Textiles/v2/issues/1621)
* **payments:** show every payout line, link payments to their source, record where money came from ([#1612](https://github.com/Jaal-Yantra-Textiles/v2/issues/1612), [#938](https://github.com/Jaal-Yantra-Textiles/v2/issues/938)) ([#1621](https://github.com/Jaal-Yantra-Textiles/v2/issues/1621)) ([217d67b](https://github.com/Jaal-Yantra-Textiles/v2/commit/217d67b792e1ab329c89c3386ae02c8ff502563c)), closes [#1614](https://github.com/Jaal-Yantra-Textiles/v2/issues/1614) [#1559](https://github.com/Jaal-Yantra-Textiles/v2/issues/1559) [#1618](https://github.com/Jaal-Yantra-Textiles/v2/issues/1618)
* **assistant:** split system prompts, wire plan executor + entity memory ([#1628](https://github.com/Jaal-Yantra-Textiles/v2/issues/1628)) ([f4eb2f1](https://github.com/Jaal-Yantra-Textiles/v2/commit/f4eb2f103d6b4fbb90fa967a9e302baecc86a0b7))
* **mcp:** structured plan executor + entity memory for multi-tool queries ([#1623](https://github.com/Jaal-Yantra-Textiles/v2/issues/1623)) ([248f71f](https://github.com/Jaal-Yantra-Textiles/v2/commit/248f71f0304db9670cea01ed98499afcfde4d097))

# [13.119.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.118.0...v13.119.0) (2026-08-28)


### Features

* **consumption:** anchor a consumption log to a product, not only a design ([#938](https://github.com/Jaal-Yantra-Textiles/v2/issues/938), [#1612](https://github.com/Jaal-Yantra-Textiles/v2/issues/1612)) ([#1618](https://github.com/Jaal-Yantra-Textiles/v2/issues/1618)) ([feca1d9](https://github.com/Jaal-Yantra-Textiles/v2/commit/feca1d9a5b731add299193c270674401f1e641ef)), closes [#1112](https://github.com/Jaal-Yantra-Textiles/v2/issues/1112) [#1397](https://github.com/Jaal-Yantra-Textiles/v2/issues/1397) [#1112](https://github.com/Jaal-Yantra-Textiles/v2/issues/1112)

# [13.118.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.117.1...v13.118.0) (2026-08-28)


### Bug Fixes

* **payments:** a Draft prior must not block the submission it becomes ([#1602](https://github.com/Jaal-Yantra-Textiles/v2/issues/1602)) ([#1605](https://github.com/Jaal-Yantra-Textiles/v2/issues/1605)) ([6ee84c5](https://github.com/Jaal-Yantra-Textiles/v2/commit/6ee84c5ec49a63deefda28074faea498b84bb8d7)), closes [#1604](https://github.com/Jaal-Yantra-Textiles/v2/issues/1604) [#1604](https://github.com/Jaal-Yantra-Textiles/v2/issues/1604)
* **payments:** a re-bill that names no runs was billed twice ([#1556](https://github.com/Jaal-Yantra-Textiles/v2/issues/1556)) ([#1602](https://github.com/Jaal-Yantra-Textiles/v2/issues/1602)) ([da05588](https://github.com/Jaal-Yantra-Textiles/v2/commit/da05588ddf68d68b9765d48f6f32a51923afc4b5)), closes [#1579](https://github.com/Jaal-Yantra-Textiles/v2/issues/1579)
* **designs:** an approved design was listed at 100x its cost ([#1601](https://github.com/Jaal-Yantra-Textiles/v2/issues/1601)) ([4625ea3](https://github.com/Jaal-Yantra-Textiles/v2/commit/4625ea3b8e28d37f56ac012ab5e4498521824fac))
* **payments:** payable-runs offered retail provenance runs as billable labour ([#1606](https://github.com/Jaal-Yantra-Textiles/v2/issues/1606)) ([#1609](https://github.com/Jaal-Yantra-Textiles/v2/issues/1609)) ([1df511e](https://github.com/Jaal-Yantra-Textiles/v2/commit/1df511ee1d3761d7679f3937b6e996f276ccb020)), closes [#1123](https://github.com/Jaal-Yantra-Textiles/v2/issues/1123) [#1602](https://github.com/Jaal-Yantra-Textiles/v2/issues/1602) [#1602](https://github.com/Jaal-Yantra-Textiles/v2/issues/1602)
* **ops:** the draft sweep called a breakdown backfill a re-pricing ([#1556](https://github.com/Jaal-Yantra-Textiles/v2/issues/1556)) ([#1608](https://github.com/Jaal-Yantra-Textiles/v2/issues/1608)) ([1bc395c](https://github.com/Jaal-Yantra-Textiles/v2/commit/1bc395c28a0151480335c3199d35ac4ae6f1dbd3)), closes [#1559](https://github.com/Jaal-Yantra-Textiles/v2/issues/1559)
* **e2e:** the gate partner's store had no defaults, so every order page was a 404 ([#1576](https://github.com/Jaal-Yantra-Textiles/v2/issues/1576)) ([#1607](https://github.com/Jaal-Yantra-Textiles/v2/issues/1607)) ([b59d58f](https://github.com/Jaal-Yantra-Textiles/v2/commit/b59d58f11c976fb089f35c2192bf1f839c3228e3))
* **ops:** the reconcile report compared a total against a rate ([#1559](https://github.com/Jaal-Yantra-Textiles/v2/issues/1559)) ([#1600](https://github.com/Jaal-Yantra-Textiles/v2/issues/1600)) ([fb8e9ef](https://github.com/Jaal-Yantra-Textiles/v2/commit/fb8e9eff167e69b0cef1ccb651990f22f063786d))


### Features

* **payments:** edit and delete partner payout methods from settings ([#1603](https://github.com/Jaal-Yantra-Textiles/v2/issues/1603)) ([b74b183](https://github.com/Jaal-Yantra-Textiles/v2/commit/b74b183d31b9ed8f32a35afc1961e26934485c5a)), closes [#1488](https://github.com/Jaal-Yantra-Textiles/v2/issues/1488)
* **payments:** submit, correct and delete a payment submission ([#1604](https://github.com/Jaal-Yantra-Textiles/v2/issues/1604)) ([#1610](https://github.com/Jaal-Yantra-Textiles/v2/issues/1610)) ([3258571](https://github.com/Jaal-Yantra-Textiles/v2/commit/3258571695477a17cd1dcd68c29c24fb278f384c)), closes [#1602](https://github.com/Jaal-Yantra-Textiles/v2/issues/1602) [#1605](https://github.com/Jaal-Yantra-Textiles/v2/issues/1605) [#1605](https://github.com/Jaal-Yantra-Textiles/v2/issues/1605)

## [13.117.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.117.0...v13.117.1) (2026-08-27)


### Bug Fixes

* **quotes:** the mint routes never read their body — every pick 400'd ([#1486](https://github.com/Jaal-Yantra-Textiles/v2/issues/1486)) ([#1599](https://github.com/Jaal-Yantra-Textiles/v2/issues/1599)) ([f0de2ea](https://github.com/Jaal-Yantra-Textiles/v2/commit/f0de2ea9fc10cf1bab8e5783dd925acbe0329e5e))

# [13.117.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.116.0...v13.117.0) (2026-08-27)


### Bug Fixes

* **partner-ui:** the detail screen could not say what a payment paid for ([#1556](https://github.com/Jaal-Yantra-Textiles/v2/issues/1556)) ([#1591](https://github.com/Jaal-Yantra-Textiles/v2/issues/1591)) ([08d1850](https://github.com/Jaal-Yantra-Textiles/v2/commit/08d185078c26a1b1feeeb4be66d28befe49e4f68)), closes [#1576](https://github.com/Jaal-Yantra-Textiles/v2/issues/1576) [#1576](https://github.com/Jaal-Yantra-Textiles/v2/issues/1576) [#1576](https://github.com/Jaal-Yantra-Textiles/v2/issues/1576) [#1586](https://github.com/Jaal-Yantra-Textiles/v2/issues/1586) [#1579](https://github.com/Jaal-Yantra-Textiles/v2/issues/1579)


### Features

* **quotes:** a custom design is quotable before anyone makes a product ([#1486](https://github.com/Jaal-Yantra-Textiles/v2/issues/1486)) ([#1588](https://github.com/Jaal-Yantra-Textiles/v2/issues/1588)) ([138e90f](https://github.com/Jaal-Yantra-Textiles/v2/commit/138e90f62255a772fa52029b3b96478a55ff61fb)), closes [#1554](https://github.com/Jaal-Yantra-Textiles/v2/issues/1554) [#1568](https://github.com/Jaal-Yantra-Textiles/v2/issues/1568) [#1564](https://github.com/Jaal-Yantra-Textiles/v2/issues/1564) [#1563](https://github.com/Jaal-Yantra-Textiles/v2/issues/1563) [#1571](https://github.com/Jaal-Yantra-Textiles/v2/issues/1571)
* **ops:** sweep the Draft payouts no run correction ever revisited ([#1556](https://github.com/Jaal-Yantra-Textiles/v2/issues/1556)) ([#1592](https://github.com/Jaal-Yantra-Textiles/v2/issues/1592)) ([29bee86](https://github.com/Jaal-Yantra-Textiles/v2/commit/29bee86ccd1e3528e1e278c39727a3c8e4776f3a)), closes [#1554](https://github.com/Jaal-Yantra-Textiles/v2/issues/1554) [#1564](https://github.com/Jaal-Yantra-Textiles/v2/issues/1564)

# [13.116.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.115.0...v13.116.0) (2026-08-27)


### Bug Fixes

* **orders:** an admin cancel never cleared partner_status, so the order stayed "live" forever ([#1574](https://github.com/Jaal-Yantra-Textiles/v2/issues/1574)) ([#1577](https://github.com/Jaal-Yantra-Textiles/v2/issues/1577)) ([4083b99](https://github.com/Jaal-Yantra-Textiles/v2/commit/4083b99af5c4f8040a6958597f9f6bc5b4cfda9e)), closes [#1565](https://github.com/Jaal-Yantra-Textiles/v2/issues/1565)
* **partner-ui:** give the block-name field an accessible name, and correct [#1576](https://github.com/Jaal-Yantra-Textiles/v2/issues/1576)'s diagnosis ([#1576](https://github.com/Jaal-Yantra-Textiles/v2/issues/1576)) ([#1584](https://github.com/Jaal-Yantra-Textiles/v2/issues/1584)) ([4025576](https://github.com/Jaal-Yantra-Textiles/v2/commit/40255769c3ee1fa393212b2b259e60c1eb1123df)), closes [#1571](https://github.com/Jaal-Yantra-Textiles/v2/issues/1571)
* **payments:** put the partner payment screen on RUNS, and make partner-ui fail loudly ([#1571](https://github.com/Jaal-Yantra-Textiles/v2/issues/1571) B half) ([#1573](https://github.com/Jaal-Yantra-Textiles/v2/issues/1573)) ([02155b5](https://github.com/Jaal-Yantra-Textiles/v2/commit/02155b5cf3e14e767b62fab650e0fcb5654fc2e3)), closes [#1565](https://github.com/Jaal-Yantra-Textiles/v2/issues/1565) [#1554](https://github.com/Jaal-Yantra-Textiles/v2/issues/1554) [#1](https://github.com/Jaal-Yantra-Textiles/v2/issues/1) [#1](https://github.com/Jaal-Yantra-Textiles/v2/issues/1) [#1576](https://github.com/Jaal-Yantra-Textiles/v2/issues/1576) [#1576](https://github.com/Jaal-Yantra-Textiles/v2/issues/1576)
* **production-runs:** the 23-day timeout enforced nothing — recover from it, then cancel at 28 days ([#1574](https://github.com/Jaal-Yantra-Textiles/v2/issues/1574)) ([#1578](https://github.com/Jaal-Yantra-Textiles/v2/issues/1578)) ([e4cd1ff](https://github.com/Jaal-Yantra-Textiles/v2/commit/e4cd1ffc98b9161a35baedc6a15b1cbecfd80100)), closes [#1228](https://github.com/Jaal-Yantra-Textiles/v2/issues/1228)


### Features

* **partner-ui:** one table of payable work, and stop offering rows that cannot be submitted ([#1571](https://github.com/Jaal-Yantra-Textiles/v2/issues/1571)) ([#1579](https://github.com/Jaal-Yantra-Textiles/v2/issues/1579)) ([69d50aa](https://github.com/Jaal-Yantra-Textiles/v2/commit/69d50aa0faec399c874a8691a89c31b9613e83bf)), closes [#1554](https://github.com/Jaal-Yantra-Textiles/v2/issues/1554)
* **ops:** re-mirror cancelled runs whose order still reads as live work ([#1574](https://github.com/Jaal-Yantra-Textiles/v2/issues/1574)) ([#1582](https://github.com/Jaal-Yantra-Textiles/v2/issues/1582)) ([1c9f0aa](https://github.com/Jaal-Yantra-Textiles/v2/commit/1c9f0aa078b76825e5265536c514fda0d584478a)), closes [PRE-#1577](https://github.com/PRE-/issues/1577)
* **production-runs:** warn the partner before the inactivity sweep cancels their run ([#1574](https://github.com/Jaal-Yantra-Textiles/v2/issues/1574)) ([#1580](https://github.com/Jaal-Yantra-Textiles/v2/issues/1580)) ([c20be2d](https://github.com/Jaal-Yantra-Textiles/v2/commit/c20be2da5abbf5eb7d4f641857e74d7dafee2529)), closes [#1464](https://github.com/Jaal-Yantra-Textiles/v2/issues/1464) [#1577](https://github.com/Jaal-Yantra-Textiles/v2/issues/1577)

# [13.115.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.114.3...v13.115.0) (2026-08-26)


### Bug Fixes

* **payments:** the money must not silently disagree with itself ([#1571](https://github.com/Jaal-Yantra-Textiles/v2/issues/1571)) ([#1572](https://github.com/Jaal-Yantra-Textiles/v2/issues/1572)) ([2c4b47d](https://github.com/Jaal-Yantra-Textiles/v2/commit/2c4b47dc4af1fc0e2b883b05fa6edef074ecfba9)), closes [#1554](https://github.com/Jaal-Yantra-Textiles/v2/issues/1554) [#1564](https://github.com/Jaal-Yantra-Textiles/v2/issues/1564)


### Features

* **ops:** a payment line's run can be corrected by hand ([#1565](https://github.com/Jaal-Yantra-Textiles/v2/issues/1565)) ([#1570](https://github.com/Jaal-Yantra-Textiles/v2/issues/1570)) ([43c8bb7](https://github.com/Jaal-Yantra-Textiles/v2/commit/43c8bb7861411ff023ddf25201ac3f2bce257da7))

## [13.114.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.114.2...v13.114.3) (2026-08-26)


### Bug Fixes

* **designs:** a sample run's rate is a price — a weak one, not nothing ([#1568](https://github.com/Jaal-Yantra-Textiles/v2/issues/1568)) ([#1569](https://github.com/Jaal-Yantra-Textiles/v2/issues/1569)) ([f0ecdd4](https://github.com/Jaal-Yantra-Textiles/v2/commit/f0ecdd4403b3b39e36b0978ba03383e21832b340)), closes [#1564](https://github.com/Jaal-Yantra-Textiles/v2/issues/1564)

## [13.114.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.114.1...v13.114.2) (2026-08-26)


### Bug Fixes

* **payments:** "not billed" and "we can't tell" were the same value ([#1565](https://github.com/Jaal-Yantra-Textiles/v2/issues/1565)) ([#1566](https://github.com/Jaal-Yantra-Textiles/v2/issues/1566)) ([54b35a3](https://github.com/Jaal-Yantra-Textiles/v2/commit/54b35a3562fad6bc5c776ead6893b949c74af893)), closes [#1556](https://github.com/Jaal-Yantra-Textiles/v2/issues/1556) [#1557](https://github.com/Jaal-Yantra-Textiles/v2/issues/1557)
* **payments:** a stored cost of 0 is not a cost — it billed nothing and passed ([#1563](https://github.com/Jaal-Yantra-Textiles/v2/issues/1563)) ([#1563](https://github.com/Jaal-Yantra-Textiles/v2/issues/1563)) ([61e91a0](https://github.com/Jaal-Yantra-Textiles/v2/commit/61e91a00c995fc43d130826718f3d9ff13f24b77))
* **designs:** the estimator reported "found nothing" as "costs nothing" ([#1564](https://github.com/Jaal-Yantra-Textiles/v2/issues/1564)) ([#1567](https://github.com/Jaal-Yantra-Textiles/v2/issues/1567)) ([c8128a5](https://github.com/Jaal-Yantra-Textiles/v2/commit/c8128a5ddfcc549cd7e66b3bd15e7a2f1f29ea94))

## [13.114.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.114.0...v13.114.1) (2026-08-26)


### Bug Fixes

* **payments:** an unpriced run is a gap in the record, not unpayable work ([#1556](https://github.com/Jaal-Yantra-Textiles/v2/issues/1556)) ([#1562](https://github.com/Jaal-Yantra-Textiles/v2/issues/1562)) ([5ded56d](https://github.com/Jaal-Yantra-Textiles/v2/commit/5ded56da13f6eeda99c952efb3b6c4ea41b9f046)), closes [#1560](https://github.com/Jaal-Yantra-Textiles/v2/issues/1560) [#1554](https://github.com/Jaal-Yantra-Textiles/v2/issues/1554)

# [13.114.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.113.0...v13.114.0) (2026-08-26)


### Bug Fixes

* **payments:** a per-piece rate was billed once — give a payment line a quantity ([#1554](https://github.com/Jaal-Yantra-Textiles/v2/issues/1554)) ([#1555](https://github.com/Jaal-Yantra-Textiles/v2/issues/1555)) ([db9465c](https://github.com/Jaal-Yantra-Textiles/v2/commit/db9465c180ec2233f0e7fcaff02f41c65340d9e2)), closes [#456](https://github.com/Jaal-Yantra-Textiles/v2/issues/456)
* **e2e:** disambiguate the Actions selector that has failed on main since 25 Aug ([#1558](https://github.com/Jaal-Yantra-Textiles/v2/issues/1558)) ([9811e91](https://github.com/Jaal-Yantra-Textiles/v2/commit/9811e9166a4444e3b77623feff34c8a24c60857e)), closes [#1488](https://github.com/Jaal-Yantra-Textiles/v2/issues/1488)
* **test:** main's shard 2 has been red since [#1555](https://github.com/Jaal-Yantra-Textiles/v2/issues/1555) — the payload had two defects ([#1561](https://github.com/Jaal-Yantra-Textiles/v2/issues/1561)) ([fe4dc58](https://github.com/Jaal-Yantra-Textiles/v2/commit/fe4dc58ff20acf85acadd023fc78ebcb21dfc4ed))
* **payments:** take the money contract out of the metadata blob ([#1556](https://github.com/Jaal-Yantra-Textiles/v2/issues/1556)) ([#1557](https://github.com/Jaal-Yantra-Textiles/v2/issues/1557)) ([f6a852d](https://github.com/Jaal-Yantra-Textiles/v2/commit/f6a852da5faeb4d3b029e1f173e424da1bcf53b9)), closes [#1554](https://github.com/Jaal-Yantra-Textiles/v2/issues/1554)
* **payments:** the payout screen listed designs — a design is not a payable thing ([#1556](https://github.com/Jaal-Yantra-Textiles/v2/issues/1556)) ([#1560](https://github.com/Jaal-Yantra-Textiles/v2/issues/1560)) ([aee04d4](https://github.com/Jaal-Yantra-Textiles/v2/commit/aee04d47bc11b690582f060cfe37fbc584c362fd)), closes [#1557](https://github.com/Jaal-Yantra-Textiles/v2/issues/1557) [#1557](https://github.com/Jaal-Yantra-Textiles/v2/issues/1557)


### Features

* **inquiries,production-runs:** answer an inquiry in conversation, and split a BOM at the moment a run is created ([#1548](https://github.com/Jaal-Yantra-Textiles/v2/issues/1548)) ([649801f](https://github.com/Jaal-Yantra-Textiles/v2/commit/649801fbf35428758bea075d0497d99b641afdcb)), closes [#1394](https://github.com/Jaal-Yantra-Textiles/v2/issues/1394) [#1531](https://github.com/Jaal-Yantra-Textiles/v2/issues/1531) [#1361](https://github.com/Jaal-Yantra-Textiles/v2/issues/1361)

# [13.113.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.112.2...v13.113.0) (2026-08-25)


### Bug Fixes

* **partners:** a product option add or edit wrote nothing ([#1521](https://github.com/Jaal-Yantra-Textiles/v2/issues/1521)) ([#1522](https://github.com/Jaal-Yantra-Textiles/v2/issues/1522)) ([7be2e62](https://github.com/Jaal-Yantra-Textiles/v2/commit/7be2e623e91726261ea26bde6e027e1920c74bcc)), closes [#1404](https://github.com/Jaal-Yantra-Textiles/v2/issues/1404)
* **quote:** a rule-bound 0 price made every bulk consignment ship free ([#1430](https://github.com/Jaal-Yantra-Textiles/v2/issues/1430)) ([03775bf](https://github.com/Jaal-Yantra-Textiles/v2/commit/03775bf8520aa08c3ccebd7087356c09eb35b00c)), closes [#1424](https://github.com/Jaal-Yantra-Textiles/v2/issues/1424) [#1424](https://github.com/Jaal-Yantra-Textiles/v2/issues/1424)
* **quote:** a step's Date input arrives as a string, so the mint 500'd ([#1389](https://github.com/Jaal-Yantra-Textiles/v2/issues/1389) S3) ([#1414](https://github.com/Jaal-Yantra-Textiles/v2/issues/1414)) ([1b67cfe](https://github.com/Jaal-Yantra-Textiles/v2/commit/1b67cfe01534dcfb1779cf4c0598546fb85f6a3c))
* **e2e:** add last_modified to content editor seed page ([#1476](https://github.com/Jaal-Yantra-Textiles/v2/issues/1476)) ([8a90c23](https://github.com/Jaal-Yantra-Textiles/v2/commit/8a90c2396aaba9b24aa629baca4c251edc4e3925))
* **shipping:** an INR carrier rate could be added straight into a EUR total ([#1434](https://github.com/Jaal-Yantra-Textiles/v2/issues/1434)) ([609f424](https://github.com/Jaal-Yantra-Textiles/v2/commit/609f4240d7d6ca452a4de4ea75bce5f302985bb4)), closes [#1424](https://github.com/Jaal-Yantra-Textiles/v2/issues/1424)
* **ops:** both orphan-store jobs asked the api_key module service for a link ([#1407](https://github.com/Jaal-Yantra-Textiles/v2/issues/1407)) ([500630a](https://github.com/Jaal-Yantra-Textiles/v2/commit/500630a3140a1e7f7d492852bcc0bbc13bfcacd2)), closes [#1401](https://github.com/Jaal-Yantra-Textiles/v2/issues/1401)
* **partner-ui:** correct the block editor's relative imports ([#1409](https://github.com/Jaal-Yantra-Textiles/v2/issues/1409)) ([442c2d7](https://github.com/Jaal-Yantra-Textiles/v2/commit/442c2d7b573a3e95ccbd68b1a4918dff8b7cc9ff))
* **storefront:** four Next 16 routes read params without awaiting ([#1438](https://github.com/Jaal-Yantra-Textiles/v2/issues/1438)) ([7550fd6](https://github.com/Jaal-Yantra-Textiles/v2/commit/7550fd6eac1910a1a9071453b0874f143483d214)), closes [#1427](https://github.com/Jaal-Yantra-Textiles/v2/issues/1427)
* **shipping:** free shipping had no upper bound, so bulk always cleared it ([#1431](https://github.com/Jaal-Yantra-Textiles/v2/issues/1431)) ([d611b60](https://github.com/Jaal-Yantra-Textiles/v2/commit/d611b6080e3b1d398081c27ec7a352517c99dee6)), closes [#1430](https://github.com/Jaal-Yantra-Textiles/v2/issues/1430) [#954](https://github.com/Jaal-Yantra-Textiles/v2/issues/954) [#1430](https://github.com/Jaal-Yantra-Textiles/v2/issues/1430)
* **quote:** freight was picked across every zone and every currency ([#1424](https://github.com/Jaal-Yantra-Textiles/v2/issues/1424)) ([26486f8](https://github.com/Jaal-Yantra-Textiles/v2/commit/26486f837d89f018e4d44df107f288d6a527cbd8)), closes [#1417](https://github.com/Jaal-Yantra-Textiles/v2/issues/1417) [#1417](https://github.com/Jaal-Yantra-Textiles/v2/issues/1417) [#1417](https://github.com/Jaal-Yantra-Textiles/v2/issues/1417) [#1389](https://github.com/Jaal-Yantra-Textiles/v2/issues/1389) [nextjs-starter-medusa#15](https://github.com/nextjs-starter-medusa/issues/15) [#1389](https://github.com/Jaal-Yantra-Textiles/v2/issues/1389)
* **shipping:** leave DOMESTIC free shipping open — cap international only ([#1432](https://github.com/Jaal-Yantra-Textiles/v2/issues/1432)) ([59d935f](https://github.com/Jaal-Yantra-Textiles/v2/commit/59d935f2726edacaf05a201673cacb3fa4a19ca9)), closes [#1431](https://github.com/Jaal-Yantra-Textiles/v2/issues/1431) [#1430](https://github.com/Jaal-Yantra-Textiles/v2/issues/1430) [#954](https://github.com/Jaal-Yantra-Textiles/v2/issues/954)
* **ci:** main has been red for four days — a migration that never ran, and three stale assertions ([#1547](https://github.com/Jaal-Yantra-Textiles/v2/issues/1547)) ([9eb2a7f](https://github.com/Jaal-Yantra-Textiles/v2/commit/9eb2a7f54dfc9d86c34e50cc6a4fb647fbfacac4)), closes [#1526](https://github.com/Jaal-Yantra-Textiles/v2/issues/1526) [#1529](https://github.com/Jaal-Yantra-Textiles/v2/issues/1529) [#1404](https://github.com/Jaal-Yantra-Textiles/v2/issues/1404) [#1472](https://github.com/Jaal-Yantra-Textiles/v2/issues/1472)
* **theme,mcp:** make the detail band see the whole spec, and stop the assistant inflating variants ([#1524](https://github.com/Jaal-Yantra-Textiles/v2/issues/1524)) ([0b7756e](https://github.com/Jaal-Yantra-Textiles/v2/commit/0b7756ee0691fcea4d3ea8da2c32a0187a7319de)), closes [nextjs-starter-medusa#29](https://github.com/nextjs-starter-medusa/issues/29)
* **shipping,quotes:** move freight onto live carrier rates — carrier wins, fallback becomes currency-aware ([#1536](https://github.com/Jaal-Yantra-Textiles/v2/issues/1536)) ([1c22ccb](https://github.com/Jaal-Yantra-Textiles/v2/commit/1c22ccb6f700e965871b3b1024ca57410be61539)), closes [#1424](https://github.com/Jaal-Yantra-Textiles/v2/issues/1424) [#1434](https://github.com/Jaal-Yantra-Textiles/v2/issues/1434) [#1528](https://github.com/Jaal-Yantra-Textiles/v2/issues/1528) [#1497](https://github.com/Jaal-Yantra-Textiles/v2/issues/1497)
* **quotes:** no buyer could accept — the quote and the cart taxed differently ([#1447](https://github.com/Jaal-Yantra-Textiles/v2/issues/1447), [#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439) S11, [#1389](https://github.com/Jaal-Yantra-Textiles/v2/issues/1389) S5, [#1486](https://github.com/Jaal-Yantra-Textiles/v2/issues/1486)) ([#1489](https://github.com/Jaal-Yantra-Textiles/v2/issues/1489)) ([f3963a3](https://github.com/Jaal-Yantra-Textiles/v2/commit/f3963a3b99e40de61ba25f11dcdeeb3da64c3fd5)), closes [#1430](https://github.com/Jaal-Yantra-Textiles/v2/issues/1430) [#1424](https://github.com/Jaal-Yantra-Textiles/v2/issues/1424) [#1430](https://github.com/Jaal-Yantra-Textiles/v2/issues/1430) [#1485](https://github.com/Jaal-Yantra-Textiles/v2/issues/1485) [#1420](https://github.com/Jaal-Yantra-Textiles/v2/issues/1420) [#1420](https://github.com/Jaal-Yantra-Textiles/v2/issues/1420)
* **storefront:** one dangling channel link 500'd EVERY partner storefront ([#1397](https://github.com/Jaal-Yantra-Textiles/v2/issues/1397)) ([97f23b0](https://github.com/Jaal-Yantra-Textiles/v2/commit/97f23b065f4164386528cfcd9c8cc512dc3510fd))
* **quotes:** one partner's quote rendered on every other partner's storefront ([#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439) S15) ([#1496](https://github.com/Jaal-Yantra-Textiles/v2/issues/1496)) ([88d4213](https://github.com/Jaal-Yantra-Textiles/v2/commit/88d4213a170ec1fbf1a06fa5d91ebf97331b4515)), closes [#1397](https://github.com/Jaal-Yantra-Textiles/v2/issues/1397) [#1397](https://github.com/Jaal-Yantra-Textiles/v2/issues/1397)
* **shipping:** price the shekel lane, and stop a test from pinning the gap ([#1544](https://github.com/Jaal-Yantra-Textiles/v2/issues/1544)) ([efa2c63](https://github.com/Jaal-Yantra-Textiles/v2/commit/efa2c638906774d247ba4df37b6fc966ff956463)), closes [#1538](https://github.com/Jaal-Yantra-Textiles/v2/issues/1538) [#1538](https://github.com/Jaal-Yantra-Textiles/v2/issues/1538)
* **quotes:** quote the buyer who already exists, instead of colliding with them ([#1507](https://github.com/Jaal-Yantra-Textiles/v2/issues/1507)) ([#1514](https://github.com/Jaal-Yantra-Textiles/v2/issues/1514)) ([c4d1a9d](https://github.com/Jaal-Yantra-Textiles/v2/commit/c4d1a9dd9715059a5ed8f30adc0a10b633011923))
* **quote:** rate with the partner's own carrier, stop quoting the return rate, and hide DDP on a domestic lane ([#1447](https://github.com/Jaal-Yantra-Textiles/v2/issues/1447)) ([#1485](https://github.com/Jaal-Yantra-Textiles/v2/issues/1485)) ([5029c4e](https://github.com/Jaal-Yantra-Textiles/v2/commit/5029c4e864f6c2b977843be231c216b4e9202807)), closes [#1430](https://github.com/Jaal-Yantra-Textiles/v2/issues/1430) [#1424](https://github.com/Jaal-Yantra-Textiles/v2/issues/1424) [#1424](https://github.com/Jaal-Yantra-Textiles/v2/issues/1424) [#1430](https://github.com/Jaal-Yantra-Textiles/v2/issues/1430)
* **tiptap:** replace Dialog with Drawer — Dialog not exported by @medusajs/ui ([#1479](https://github.com/Jaal-Yantra-Textiles/v2/issues/1479)) ([427776c](https://github.com/Jaal-Yantra-Textiles/v2/commit/427776c02ccb5665d9f26dc9cfcc7b018b485e31))
* **partner-ui:** respect parent_category_id and include_descendants_tree in partner category API ([#1410](https://github.com/Jaal-Yantra-Textiles/v2/issues/1410)) ([6a998c5](https://github.com/Jaal-Yantra-Textiles/v2/commit/6a998c5b6a61161b452c5936f3812a9daa8e3295))
* **storefront:** scope the publishable-key lookup to one tenant ([#1399](https://github.com/Jaal-Yantra-Textiles/v2/issues/1399) item 2) ([#1400](https://github.com/Jaal-Yantra-Textiles/v2/issues/1400)) ([3eff218](https://github.com/Jaal-Yantra-Textiles/v2/commit/3eff218da4fe464e74609d6341906446b985ec01)), closes [#1397](https://github.com/Jaal-Yantra-Textiles/v2/issues/1397)
* **shipping:** stamp the freight fallback onto the options that already exist ([#1538](https://github.com/Jaal-Yantra-Textiles/v2/issues/1538)) ([#1539](https://github.com/Jaal-Yantra-Textiles/v2/issues/1539)) ([93dd8d8](https://github.com/Jaal-Yantra-Textiles/v2/commit/93dd8d8be335da71bc3575c7af24dd9d84d88f93)), closes [#1536](https://github.com/Jaal-Yantra-Textiles/v2/issues/1536) [#1536](https://github.com/Jaal-Yantra-Textiles/v2/issues/1536)
* **quotes:** stop one buyer's freight winning another's quote, and stop readiness reading silence as a rate ([#1527](https://github.com/Jaal-Yantra-Textiles/v2/issues/1527), [#1528](https://github.com/Jaal-Yantra-Textiles/v2/issues/1528)) ([#1533](https://github.com/Jaal-Yantra-Textiles/v2/issues/1533)) ([e52f14c](https://github.com/Jaal-Yantra-Textiles/v2/commit/e52f14c6594490de314877a01b0cb23805520ea6)), closes [#1424](https://github.com/Jaal-Yantra-Textiles/v2/issues/1424) [#1430](https://github.com/Jaal-Yantra-Textiles/v2/issues/1430) [#1485](https://github.com/Jaal-Yantra-Textiles/v2/issues/1485) [#1517](https://github.com/Jaal-Yantra-Textiles/v2/issues/1517) [#1485](https://github.com/Jaal-Yantra-Textiles/v2/issues/1485) [#1495](https://github.com/Jaal-Yantra-Textiles/v2/issues/1495)
* **quotes:** tell the buyer how many pieces, not how many rows ([#1540](https://github.com/Jaal-Yantra-Textiles/v2/issues/1540)) ([65c49f4](https://github.com/Jaal-Yantra-Textiles/v2/commit/65c49f4f82b125c8b2aaa4d42c43f36fdd40ff90))
* **consumption:** the brand-store heuristic broke on every partner deletion ([#1398](https://github.com/Jaal-Yantra-Textiles/v2/issues/1398)) ([2bc1129](https://github.com/Jaal-Yantra-Textiles/v2/commit/2bc1129082a77771d4086fbab75b06d5e41554a7))
* **quote:** the buyer page priced freight from EVERY tenant's locations ([#1433](https://github.com/Jaal-Yantra-Textiles/v2/issues/1433)) ([52a0260](https://github.com/Jaal-Yantra-Textiles/v2/commit/52a02609a59bedf1f9656b19b2ffa2acaa00e311)), closes [#1397](https://github.com/Jaal-Yantra-Textiles/v2/issues/1397)
* **admin:** the carrier picker took the mint wizard down on render ([#1447](https://github.com/Jaal-Yantra-Textiles/v2/issues/1447)) ([#1484](https://github.com/Jaal-Yantra-Textiles/v2/issues/1484)) ([91cef1c](https://github.com/Jaal-Yantra-Textiles/v2/commit/91cef1cf113f9384cb8cf65ff3220d477c06f49e))
* **deploy:** the migration gate could strand a migration, and force_migrate could not recover it ([#1473](https://github.com/Jaal-Yantra-Textiles/v2/issues/1473)) ([390fa46](https://github.com/Jaal-Yantra-Textiles/v2/commit/390fa46d3911848d565bc6e46fddcbdaf6d30cda)), closes [#1464](https://github.com/Jaal-Yantra-Textiles/v2/issues/1464)
* **quotes:** the mint events reached no flow at all ([#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439), [#1420](https://github.com/Jaal-Yantra-Textiles/v2/issues/1420)) ([#1491](https://github.com/Jaal-Yantra-Textiles/v2/issues/1491)) ([5fba8d6](https://github.com/Jaal-Yantra-Textiles/v2/commit/5fba8d6d5bbdd1820aad8119f41672811a6e69d5))
* **quote:** the mint froze a null price, so it failed 100% of the time ([#1389](https://github.com/Jaal-Yantra-Textiles/v2/issues/1389) S3) ([#1413](https://github.com/Jaal-Yantra-Textiles/v2/issues/1413)) ([9cf6665](https://github.com/Jaal-Yantra-Textiles/v2/commit/9cf66657ff807a98434a216ea638cc8fa6b1111a))
* **quotes:** the mint ignored the hand-typed freight, so no export could be quoted ([#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439) S12) ([#1490](https://github.com/Jaal-Yantra-Textiles/v2/issues/1490)) ([2648db8](https://github.com/Jaal-Yantra-Textiles/v2/commit/2648db8b05a0a495accb30a14e82d04ae5530f34))
* **quote:** the minted price list priced nothing — wrong rule attribute ([#1389](https://github.com/Jaal-Yantra-Textiles/v2/issues/1389) S3) ([#1416](https://github.com/Jaal-Yantra-Textiles/v2/issues/1416)) ([bd885dc](https://github.com/Jaal-Yantra-Textiles/v2/commit/bd885dc5bad9a71ccf6c9f5bb9eff7e0bbec9908))
* **quotes:** the refusal blamed the partner's typed rate, not the missing lane ([#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439) S16) ([#1497](https://github.com/Jaal-Yantra-Textiles/v2/issues/1497)) ([25833ff](https://github.com/Jaal-Yantra-Textiles/v2/commit/25833fffe1fb0387a0d27796c6c5d9a35ed44e69))
* **shipping:** the seller tax ID was keyed on the consignee, not the exporter ([#348](https://github.com/Jaal-Yantra-Textiles/v2/issues/348)) ([#1480](https://github.com/Jaal-Yantra-Textiles/v2/issues/1480)) ([1f034f7](https://github.com/Jaal-Yantra-Textiles/v2/commit/1f034f7636c39e54f806a1c47ce0b4473c1befb9)), closes [#1236](https://github.com/Jaal-Yantra-Textiles/v2/issues/1236)
* **website:** the storefront's TipTap viewer dropped every image, video and link ([#1519](https://github.com/Jaal-Yantra-Textiles/v2/issues/1519)) ([16c4366](https://github.com/Jaal-Yantra-Textiles/v2/commit/16c4366f1f9bfa9833e0ab67dccf07c1d3500bf0)), closes [#1438](https://github.com/Jaal-Yantra-Textiles/v2/issues/1438) [#27](https://github.com/Jaal-Yantra-Textiles/v2/issues/27)
* **quotes:** the tenant guard now refuses what it cannot identify ([#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439), [#1496](https://github.com/Jaal-Yantra-Textiles/v2/issues/1496)) ([#1499](https://github.com/Jaal-Yantra-Textiles/v2/issues/1499)) ([47fa1c9](https://github.com/Jaal-Yantra-Textiles/v2/commit/47fa1c9a56773e541380e2b401dddb32faf66a50)), closes [#1397](https://github.com/Jaal-Yantra-Textiles/v2/issues/1397) [#1397](https://github.com/Jaal-Yantra-Textiles/v2/issues/1397) [#1495](https://github.com/Jaal-Yantra-Textiles/v2/issues/1495)
* **partners:** three cross-tenant holes in the pricing and customer-group surfaces ([#1404](https://github.com/Jaal-Yantra-Textiles/v2/issues/1404)) ([b3790cb](https://github.com/Jaal-Yantra-Textiles/v2/commit/b3790cb5d46dc168afcd02f94f39f6028cc198bf)), closes [#1389](https://github.com/Jaal-Yantra-Textiles/v2/issues/1389)
* **mcp:** three partner tools that could never succeed, + a sweep that finds the class ([#1394](https://github.com/Jaal-Yantra-Textiles/v2/issues/1394)) ([#1395](https://github.com/Jaal-Yantra-Textiles/v2/issues/1395)) ([5292f1b](https://github.com/Jaal-Yantra-Textiles/v2/commit/5292f1b91629c5605469e7055a8a9521936e434e)), closes [#1393](https://github.com/Jaal-Yantra-Textiles/v2/issues/1393) [#1371](https://github.com/Jaal-Yantra-Textiles/v2/issues/1371)
* **content:** trigger storefront revalidation on block/page edits and replace window.prompt with Medusa UI dialogs ([#1458](https://github.com/Jaal-Yantra-Textiles/v2/issues/1458)) ([1e568c6](https://github.com/Jaal-Yantra-Textiles/v2/commit/1e568c61d4203c29f34188afe75604ce2bc0215d))
* **storefront:** use parent_category.* and category_children.* field expansion in store product-categories API ([#1437](https://github.com/Jaal-Yantra-Textiles/v2/issues/1437)) ([f89aa18](https://github.com/Jaal-Yantra-Textiles/v2/commit/f89aa1899cfb5013683211f435c38ed0274ae2ab))
* **partner-ui:** wrap Select.Item in Select.Content in block editor ([#1412](https://github.com/Jaal-Yantra-Textiles/v2/issues/1412)) ([d3261d1](https://github.com/Jaal-Yantra-Textiles/v2/commit/d3261d115e69541919de490054f2877b65800f22))


### Features

* **quote:** a B2B per-line trade price, in the partner store's currency ([#1475](https://github.com/Jaal-Yantra-Textiles/v2/issues/1475)) ([33da0c8](https://github.com/Jaal-Yantra-Textiles/v2/commit/33da0c8b80e79f71e04bff908d9094cb4a1c4401)), closes [#1446](https://github.com/Jaal-Yantra-Textiles/v2/issues/1446) [#1446](https://github.com/Jaal-Yantra-Textiles/v2/issues/1446) [#1446](https://github.com/Jaal-Yantra-Textiles/v2/issues/1446) [#1463](https://github.com/Jaal-Yantra-Textiles/v2/issues/1463)
* **production-runs:** add admin accept/start/finish lifecycle endpoints + list page ([#1415](https://github.com/Jaal-Yantra-Textiles/v2/issues/1415)) ([bbed465](https://github.com/Jaal-Yantra-Textiles/v2/commit/bbed465c58270b1f7c9afdc66bbe5de58de9b5c7))
* **mcp:** add category + collection CRUD tools to admin MCP registry ([#1403](https://github.com/Jaal-Yantra-Textiles/v2/issues/1403)) ([3122bbf](https://github.com/Jaal-Yantra-Textiles/v2/commit/3122bbfcf22f43bf2616a99a88556e2996044f0d))
* **production-runs:** admin lifecycle UI buttons, parent-only list with partner resolution ([#1426](https://github.com/Jaal-Yantra-Textiles/v2/issues/1426)) ([acf4a61](https://github.com/Jaal-Yantra-Textiles/v2/commit/acf4a61bfcf9a122ff92bab24c0feb8c7935cb31))
* **quotes:** admin surface, detail views on both sides, activity log ([#1419](https://github.com/Jaal-Yantra-Textiles/v2/issues/1419)) ([#1425](https://github.com/Jaal-Yantra-Textiles/v2/issues/1425)) ([b1846ee](https://github.com/Jaal-Yantra-Textiles/v2/commit/b1846eee223f836efd86b4131c1b5ad5f638308e)), closes [#1417](https://github.com/Jaal-Yantra-Textiles/v2/issues/1417) [#1417](https://github.com/Jaal-Yantra-Textiles/v2/issues/1417) [#1417](https://github.com/Jaal-Yantra-Textiles/v2/issues/1417) [#1389](https://github.com/Jaal-Yantra-Textiles/v2/issues/1389) [nextjs-starter-medusa#15](https://github.com/nextjs-starter-medusa/issues/15) [#1389](https://github.com/Jaal-Yantra-Textiles/v2/issues/1389) [#1404](https://github.com/Jaal-Yantra-Textiles/v2/issues/1404) [#1420](https://github.com/Jaal-Yantra-Textiles/v2/issues/1420)
* **customers:** adopt a buyer who already exists on the platform, and say so ([#1515](https://github.com/Jaal-Yantra-Textiles/v2/issues/1515)) ([#1520](https://github.com/Jaal-Yantra-Textiles/v2/issues/1520)) ([dd56869](https://github.com/Jaal-Yantra-Textiles/v2/commit/dd568698ed8492d6545508529575ba2e7706b0f0))
* **production-runs:** an admin surface for goods movement, and a way to re-book a cancelled hop ([#1541](https://github.com/Jaal-Yantra-Textiles/v2/issues/1541)) ([24cec60](https://github.com/Jaal-Yantra-Textiles/v2/commit/24cec60bbacc1ba1b76b6521b60c8bbfca1d660e)), closes [#891](https://github.com/Jaal-Yantra-Textiles/v2/issues/891)
* **design-inquiries:** ask partners what they can make, generated from the spec ([#1531](https://github.com/Jaal-Yantra-Textiles/v2/issues/1531)) ([#1532](https://github.com/Jaal-Yantra-Textiles/v2/issues/1532)) ([9b6736b](https://github.com/Jaal-Yantra-Textiles/v2/commit/9b6736b789e1b647cbc0e749907456bf4b415bf9)), closes [#1529](https://github.com/Jaal-Yantra-Textiles/v2/issues/1529) [#1261](https://github.com/Jaal-Yantra-Textiles/v2/issues/1261) [#1529](https://github.com/Jaal-Yantra-Textiles/v2/issues/1529) [#1487](https://github.com/Jaal-Yantra-Textiles/v2/issues/1487) [#1496](https://github.com/Jaal-Yantra-Textiles/v2/issues/1496) [#1345](https://github.com/Jaal-Yantra-Textiles/v2/issues/1345)
* **quotes:** attach a design to any quote line, and refuse a foreign one ([#1501](https://github.com/Jaal-Yantra-Textiles/v2/issues/1501), [#1486](https://github.com/Jaal-Yantra-Textiles/v2/issues/1486)) ([#1501](https://github.com/Jaal-Yantra-Textiles/v2/issues/1501)) ([751ab0a](https://github.com/Jaal-Yantra-Textiles/v2/commit/751ab0a1f6ba919bafebae14ebaa64b2a05233e3)), closes [#1496](https://github.com/Jaal-Yantra-Textiles/v2/issues/1496)
* **visual-editor:** body editor drawer, floating TipTap toolbar, inline editing fix ([#1482](https://github.com/Jaal-Yantra-Textiles/v2/issues/1482)) ([eb2059e](https://github.com/Jaal-Yantra-Textiles/v2/commit/eb2059ece294940dc9dabed41f0cb1eceb48b0de)), closes [#20](https://github.com/Jaal-Yantra-Textiles/v2/issues/20) [#1447](https://github.com/Jaal-Yantra-Textiles/v2/issues/1447)
* **admin:** bring the mint wizard to parity with the partner one ([#1477](https://github.com/Jaal-Yantra-Textiles/v2/issues/1477)) ([71c9b9b](https://github.com/Jaal-Yantra-Textiles/v2/commit/71c9b9b86bfd1752b1cbe4a3e90c05bb51b72b90)), closes [#1446](https://github.com/Jaal-Yantra-Textiles/v2/issues/1446) [#1352](https://github.com/Jaal-Yantra-Textiles/v2/issues/1352)
* **quote:** buyer identity as columns, and a repeat quote supersedes the old one ([#1460](https://github.com/Jaal-Yantra-Textiles/v2/issues/1460)) ([077f6d1](https://github.com/Jaal-Yantra-Textiles/v2/commit/077f6d150cc10df51b8c485314c119637a1b58a2)), closes [#1440](https://github.com/Jaal-Yantra-Textiles/v2/issues/1440) [#1435](https://github.com/Jaal-Yantra-Textiles/v2/issues/1435) [#1435](https://github.com/Jaal-Yantra-Textiles/v2/issues/1435) [#1459](https://github.com/Jaal-Yantra-Textiles/v2/issues/1459)
* **quote:** compute tax on a quote, and say so when it cannot ([#1478](https://github.com/Jaal-Yantra-Textiles/v2/issues/1478)) ([18033cb](https://github.com/Jaal-Yantra-Textiles/v2/commit/18033cbd30f788f9781d5df817f7c83d14d3ae42)), closes [#1447](https://github.com/Jaal-Yantra-Textiles/v2/issues/1447) [#1447](https://github.com/Jaal-Yantra-Textiles/v2/issues/1447) [#19](https://github.com/Jaal-Yantra-Textiles/v2/issues/19) [#1438](https://github.com/Jaal-Yantra-Textiles/v2/issues/1438) [#19](https://github.com/Jaal-Yantra-Textiles/v2/issues/19)
* **quotes:** convert a carrier's freight into the quote currency instead of dropping it ([#1502](https://github.com/Jaal-Yantra-Textiles/v2/issues/1502), [#1498](https://github.com/Jaal-Yantra-Textiles/v2/issues/1498)) ([#1505](https://github.com/Jaal-Yantra-Textiles/v2/issues/1505)) ([af1b377](https://github.com/Jaal-Yantra-Textiles/v2/commit/af1b377906cd8098e6deff97529a35cf6980b74d)), closes [#1424](https://github.com/Jaal-Yantra-Textiles/v2/issues/1424) [#1424](https://github.com/Jaal-Yantra-Textiles/v2/issues/1424)
* **quotes:** correct a quote in place before the buyer accepts ([#1526](https://github.com/Jaal-Yantra-Textiles/v2/issues/1526)) ([77e1c09](https://github.com/Jaal-Yantra-Textiles/v2/commit/77e1c094b4cdc5182bc006235f5c00b5f3288ac1)), closes [#1435](https://github.com/Jaal-Yantra-Textiles/v2/issues/1435) [#1510](https://github.com/Jaal-Yantra-Textiles/v2/issues/1510) [#1509](https://github.com/Jaal-Yantra-Textiles/v2/issues/1509)
* **quotes:** email the quote, quote a design, and let the buyer act on it ([#1420](https://github.com/Jaal-Yantra-Textiles/v2/issues/1420), [#1486](https://github.com/Jaal-Yantra-Textiles/v2/issues/1486), [#1389](https://github.com/Jaal-Yantra-Textiles/v2/issues/1389), [#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439) S11) ([#1488](https://github.com/Jaal-Yantra-Textiles/v2/issues/1488)) ([836841f](https://github.com/Jaal-Yantra-Textiles/v2/commit/836841ffbb81aabd76877f8364f551b1f38a4eb7)), closes [#1450](https://github.com/Jaal-Yantra-Textiles/v2/issues/1450) [#1447](https://github.com/Jaal-Yantra-Textiles/v2/issues/1447) [#959](https://github.com/Jaal-Yantra-Textiles/v2/issues/959) [#1450](https://github.com/Jaal-Yantra-Textiles/v2/issues/1450) [#938](https://github.com/Jaal-Yantra-Textiles/v2/issues/938) [#938](https://github.com/Jaal-Yantra-Textiles/v2/issues/938) [#1430](https://github.com/Jaal-Yantra-Textiles/v2/issues/1430) [#1333](https://github.com/Jaal-Yantra-Textiles/v2/issues/1333) [#1447](https://github.com/Jaal-Yantra-Textiles/v2/issues/1447) [#348](https://github.com/Jaal-Yantra-Textiles/v2/issues/348) [#1447](https://github.com/Jaal-Yantra-Textiles/v2/issues/1447) [#1435](https://github.com/Jaal-Yantra-Textiles/v2/issues/1435) [#1482](https://github.com/Jaal-Yantra-Textiles/v2/issues/1482)
* **shipping:** export hubs come from location ownership, not an env var ([#1498](https://github.com/Jaal-Yantra-Textiles/v2/issues/1498)) ([#1503](https://github.com/Jaal-Yantra-Textiles/v2/issues/1503)) ([f834672](https://github.com/Jaal-Yantra-Textiles/v2/commit/f834672cbf6bb5927ec3d7c525c24075a2477321)), closes [#1500](https://github.com/Jaal-Yantra-Textiles/v2/issues/1500) [#1500](https://github.com/Jaal-Yantra-Textiles/v2/issues/1500)
* **shipping:** expose Shiprocket to stores, domestic + international ([#1417](https://github.com/Jaal-Yantra-Textiles/v2/issues/1417)) ([#1417](https://github.com/Jaal-Yantra-Textiles/v2/issues/1417)) ([08039ce](https://github.com/Jaal-Yantra-Textiles/v2/commit/08039ce7e8d0680a2033894044266f0af0f1141f)), closes [#1389](https://github.com/Jaal-Yantra-Textiles/v2/issues/1389) [nextjs-starter-medusa#15](https://github.com/nextjs-starter-medusa/issues/15)
* **designs:** give a design a garment type, inferred when nobody types one ([#938](https://github.com/Jaal-Yantra-Textiles/v2/issues/938)) ([#1487](https://github.com/Jaal-Yantra-Textiles/v2/issues/1487)) ([699bbd4](https://github.com/Jaal-Yantra-Textiles/v2/commit/699bbd4be8a3bdabc1fb2304ba4bd0d0464f606e)), closes [#939](https://github.com/Jaal-Yantra-Textiles/v2/issues/939) [#1486](https://github.com/Jaal-Yantra-Textiles/v2/issues/1486) [#1348](https://github.com/Jaal-Yantra-Textiles/v2/issues/1348) [#1348](https://github.com/Jaal-Yantra-Textiles/v2/issues/1348)
* goods movement on the timeline, the inquiry in a modal, and ten photographs rescued ([#1542](https://github.com/Jaal-Yantra-Textiles/v2/issues/1542), [#1543](https://github.com/Jaal-Yantra-Textiles/v2/issues/1543), WhatsApp media) ([#1545](https://github.com/Jaal-Yantra-Textiles/v2/issues/1545)) ([d398fb8](https://github.com/Jaal-Yantra-Textiles/v2/commit/d398fb819e70ef1bcd62fc9ae1288c5defd9b41d)), closes [#1541](https://github.com/Jaal-Yantra-Textiles/v2/issues/1541) [#1246](https://github.com/Jaal-Yantra-Textiles/v2/issues/1246) [#891](https://github.com/Jaal-Yantra-Textiles/v2/issues/891) [#891](https://github.com/Jaal-Yantra-Textiles/v2/issues/891) [#891](https://github.com/Jaal-Yantra-Textiles/v2/issues/891) [#1541](https://github.com/Jaal-Yantra-Textiles/v2/issues/1541) [#891](https://github.com/Jaal-Yantra-Textiles/v2/issues/891) [#891](https://github.com/Jaal-Yantra-Textiles/v2/issues/891) [#1531](https://github.com/Jaal-Yantra-Textiles/v2/issues/1531) [#1531](https://github.com/Jaal-Yantra-Textiles/v2/issues/1531) [#1531](https://github.com/Jaal-Yantra-Textiles/v2/issues/1531)
* **content:** GrapeJS-style visual block editor — all 6 phases ([#1472](https://github.com/Jaal-Yantra-Textiles/v2/issues/1472)) ([a38795f](https://github.com/Jaal-Yantra-Textiles/v2/commit/a38795f4e6ab2afb56241d2b94a401301b1b44da)), closes [#1465](https://github.com/Jaal-Yantra-Textiles/v2/issues/1465) [#1467](https://github.com/Jaal-Yantra-Textiles/v2/issues/1467) [#1468](https://github.com/Jaal-Yantra-Textiles/v2/issues/1468) [#1469](https://github.com/Jaal-Yantra-Textiles/v2/issues/1469) [#1470](https://github.com/Jaal-Yantra-Textiles/v2/issues/1470) [#1471](https://github.com/Jaal-Yantra-Textiles/v2/issues/1471)
* **quotes:** imagery, the production spec, and who is producing it ([#1428](https://github.com/Jaal-Yantra-Textiles/v2/issues/1428)) ([#1429](https://github.com/Jaal-Yantra-Textiles/v2/issues/1429)) ([fd70770](https://github.com/Jaal-Yantra-Textiles/v2/commit/fd70770de81f8eb5d9181d9f6edf84c202ae759e)), closes [#1364](https://github.com/Jaal-Yantra-Textiles/v2/issues/1364)
* **crm-extension:** inject images from any web page into a design's moodboard ([#1502](https://github.com/Jaal-Yantra-Textiles/v2/issues/1502)) ([55caa6d](https://github.com/Jaal-Yantra-Textiles/v2/commit/55caa6d40316dd45ca2ab654637604a38d1d2f2e))
* **production-runs:** let a chain stage wait on goods, and stop the cascade stalling ([#1529](https://github.com/Jaal-Yantra-Textiles/v2/issues/1529)) ([#1530](https://github.com/Jaal-Yantra-Textiles/v2/issues/1530)) ([2d18925](https://github.com/Jaal-Yantra-Textiles/v2/commit/2d18925d0d7fd36b044d929a34d6095d99fdffe8)), closes [#1261](https://github.com/Jaal-Yantra-Textiles/v2/issues/1261)
* **design-inquiries:** let a partner actually answer — partner API + the wizard ([#1531](https://github.com/Jaal-Yantra-Textiles/v2/issues/1531) slice 2) ([#1534](https://github.com/Jaal-Yantra-Textiles/v2/issues/1534)) ([8c616e8](https://github.com/Jaal-Yantra-Textiles/v2/commit/8c616e89606bc3adf5e06ad72016ae197bb70a0f)), closes [#1496](https://github.com/Jaal-Yantra-Textiles/v2/issues/1496) [#1404](https://github.com/Jaal-Yantra-Textiles/v2/issues/1404) [#1482](https://github.com/Jaal-Yantra-Textiles/v2/issues/1482)
* **quotes:** let a partner withdraw their own quote, instead of asking an admin ([#1517](https://github.com/Jaal-Yantra-Textiles/v2/issues/1517), [#1452](https://github.com/Jaal-Yantra-Textiles/v2/issues/1452)) ([#1518](https://github.com/Jaal-Yantra-Textiles/v2/issues/1518)) ([46b9e47](https://github.com/Jaal-Yantra-Textiles/v2/commit/46b9e4718b435ab34800b38ca2826239ed4b0c14)), closes [#1389](https://github.com/Jaal-Yantra-Textiles/v2/issues/1389) [#1394](https://github.com/Jaal-Yantra-Textiles/v2/issues/1394) [#1516](https://github.com/Jaal-Yantra-Textiles/v2/issues/1516) [#1404](https://github.com/Jaal-Yantra-Textiles/v2/issues/1404) [#1435](https://github.com/Jaal-Yantra-Textiles/v2/issues/1435)
* **quotes,shipping:** make `active` mean active, state the size, split export origins ([#1510](https://github.com/Jaal-Yantra-Textiles/v2/issues/1510), [#1517](https://github.com/Jaal-Yantra-Textiles/v2/issues/1517), [#1498](https://github.com/Jaal-Yantra-Textiles/v2/issues/1498)) ([#1525](https://github.com/Jaal-Yantra-Textiles/v2/issues/1525)) ([c916489](https://github.com/Jaal-Yantra-Textiles/v2/commit/c916489f6bb78e978b19a03501e2713364084b49)), closes [#1348](https://github.com/Jaal-Yantra-Textiles/v2/issues/1348) [nextjs-starter-medusa#30](https://github.com/nextjs-starter-medusa/issues/30) [starter#30](https://github.com/starter/issues/30)
* **quote:** mint a quote that actually prices the buyer's cart ([#1389](https://github.com/Jaal-Yantra-Textiles/v2/issues/1389) S3) ([#1411](https://github.com/Jaal-Yantra-Textiles/v2/issues/1411)) ([366bf94](https://github.com/Jaal-Yantra-Textiles/v2/commit/366bf94095f93cc719cdde12ea1d04d58032a918)), closes [#1408](https://github.com/Jaal-Yantra-Textiles/v2/issues/1408)
* **quote:** one builder, a basket model, a shared estimate and a provenance shaper ([#1389](https://github.com/Jaal-Yantra-Textiles/v2/issues/1389) S2) ([#1402](https://github.com/Jaal-Yantra-Textiles/v2/issues/1402)) ([165b2a1](https://github.com/Jaal-Yantra-Textiles/v2/commit/165b2a1f7a30519c9b5f3fbc7055660f5047cbc7)), closes [#1394](https://github.com/Jaal-Yantra-Textiles/v2/issues/1394)
* **design-inquiries,whatsapp:** one-tap invite — an `inquiry` deeplink and the template that carries it ([#1531](https://github.com/Jaal-Yantra-Textiles/v2/issues/1531) slice 3) ([#1535](https://github.com/Jaal-Yantra-Textiles/v2/issues/1535)) ([29f2bb7](https://github.com/Jaal-Yantra-Textiles/v2/commit/29f2bb7ff9cff4d9a29e55bd2703beb32235bbb0)), closes [#1529](https://github.com/Jaal-Yantra-Textiles/v2/issues/1529)
* **partners:** partner deletion now takes its tenant with it, and has an undo ([#1399](https://github.com/Jaal-Yantra-Textiles/v2/issues/1399) items 1 + 3) ([#1401](https://github.com/Jaal-Yantra-Textiles/v2/issues/1401)) ([3f02f67](https://github.com/Jaal-Yantra-Textiles/v2/commit/3f02f6798ba30235faf649ee1924cb0939555628)), closes [#1306](https://github.com/Jaal-Yantra-Textiles/v2/issues/1306)
* **quote:** partner-quote module — model, token, compare rule ([#1389](https://github.com/Jaal-Yantra-Textiles/v2/issues/1389) S1) ([#1396](https://github.com/Jaal-Yantra-Textiles/v2/issues/1396)) ([8336792](https://github.com/Jaal-Yantra-Textiles/v2/commit/8336792eb8d0fdff9b52d7f8ad18d4aa94eb634e)), closes [#1345](https://github.com/Jaal-Yantra-Textiles/v2/issues/1345) [#1208](https://github.com/Jaal-Yantra-Textiles/v2/issues/1208)
* **products:** pick colours from a palette, and draw the swatch ([#1521](https://github.com/Jaal-Yantra-Textiles/v2/issues/1521)) ([#1523](https://github.com/Jaal-Yantra-Textiles/v2/issues/1523)) ([729daf2](https://github.com/Jaal-Yantra-Textiles/v2/commit/729daf22bfbdf1f51f7b0500b9cac8892c980014)), closes [#1482](https://github.com/Jaal-Yantra-Textiles/v2/issues/1482) [nextjs-starter-medusa#28](https://github.com/nextjs-starter-medusa/issues/28)
* **admin:** quote surface — searchable table, ActionMenu detail, stepped mint ([#1463](https://github.com/Jaal-Yantra-Textiles/v2/issues/1463)) ([428cf15](https://github.com/Jaal-Yantra-Textiles/v2/commit/428cf15b58c88b68fd77b072a055879af8b1eb93)), closes [#1443](https://github.com/Jaal-Yantra-Textiles/v2/issues/1443) [#1444](https://github.com/Jaal-Yantra-Textiles/v2/issues/1444) [#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439) [#1443](https://github.com/Jaal-Yantra-Textiles/v2/issues/1443) [#1441](https://github.com/Jaal-Yantra-Textiles/v2/issues/1441) [#1443](https://github.com/Jaal-Yantra-Textiles/v2/issues/1443) [#1444](https://github.com/Jaal-Yantra-Textiles/v2/issues/1444) [#1445](https://github.com/Jaal-Yantra-Textiles/v2/issues/1445)
* **mcp:** quotes are reachable from both assistants ([#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439), [#1306](https://github.com/Jaal-Yantra-Textiles/v2/issues/1306)) ([#1494](https://github.com/Jaal-Yantra-Textiles/v2/issues/1494)) ([e5670ed](https://github.com/Jaal-Yantra-Textiles/v2/commit/e5670ed8bb960380ac6b2c5809d4c47391254ce5)), closes [#1348](https://github.com/Jaal-Yantra-Textiles/v2/issues/1348)
* **shipping:** rate an export from an HQ pin when the partner's cannot ([#1498](https://github.com/Jaal-Yantra-Textiles/v2/issues/1498), [#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439)) ([#1500](https://github.com/Jaal-Yantra-Textiles/v2/issues/1500)) ([fb30ed3](https://github.com/Jaal-Yantra-Textiles/v2/commit/fb30ed38a915c514e2f093557aa1588e2f745ab5)), closes [#1430](https://github.com/Jaal-Yantra-Textiles/v2/issues/1430) [#1424](https://github.com/Jaal-Yantra-Textiles/v2/issues/1424) [#1497](https://github.com/Jaal-Yantra-Textiles/v2/issues/1497) [#1497](https://github.com/Jaal-Yantra-Textiles/v2/issues/1497)
* **quote:** real pagination, search and sort on both quote list endpoints ([#1461](https://github.com/Jaal-Yantra-Textiles/v2/issues/1461)) ([5602a43](https://github.com/Jaal-Yantra-Textiles/v2/commit/5602a434cafbdc8db245d21d5d3d7ca15023367a)), closes [#1441](https://github.com/Jaal-Yantra-Textiles/v2/issues/1441) [#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439) [#1397](https://github.com/Jaal-Yantra-Textiles/v2/issues/1397) [#1433](https://github.com/Jaal-Yantra-Textiles/v2/issues/1433) [#1459](https://github.com/Jaal-Yantra-Textiles/v2/issues/1459)
* **quote:** refuse to mint what cannot be shipped or priced ([#1462](https://github.com/Jaal-Yantra-Textiles/v2/issues/1462)) ([0bdf91c](https://github.com/Jaal-Yantra-Textiles/v2/commit/0bdf91ce87f6b51d17ca9c1904beeae56ded7cd7)), closes [#1445](https://github.com/Jaal-Yantra-Textiles/v2/issues/1445) [#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439) [#1416](https://github.com/Jaal-Yantra-Textiles/v2/issues/1416) [#1424](https://github.com/Jaal-Yantra-Textiles/v2/issues/1424) [#1430](https://github.com/Jaal-Yantra-Textiles/v2/issues/1430) [#1433](https://github.com/Jaal-Yantra-Textiles/v2/issues/1433) [#1434](https://github.com/Jaal-Yantra-Textiles/v2/issues/1434) [#1447](https://github.com/Jaal-Yantra-Textiles/v2/issues/1447) [#1459](https://github.com/Jaal-Yantra-Textiles/v2/issues/1459) [#1445](https://github.com/Jaal-Yantra-Textiles/v2/issues/1445) [#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439) [#1424](https://github.com/Jaal-Yantra-Textiles/v2/issues/1424) [#1430](https://github.com/Jaal-Yantra-Textiles/v2/issues/1430) [#1433](https://github.com/Jaal-Yantra-Textiles/v2/issues/1433) [#1434](https://github.com/Jaal-Yantra-Textiles/v2/issues/1434) [#1447](https://github.com/Jaal-Yantra-Textiles/v2/issues/1447) [#1444](https://github.com/Jaal-Yantra-Textiles/v2/issues/1444)
* **partners:** scope price lists to a store, and validate both ends of a rule ([#1405](https://github.com/Jaal-Yantra-Textiles/v2/issues/1405) item 1) ([#1408](https://github.com/Jaal-Yantra-Textiles/v2/issues/1408)) ([6c7589f](https://github.com/Jaal-Yantra-Textiles/v2/commit/6c7589f9b692bea5118d5c4dda117eb28ea73673)), closes [#1389](https://github.com/Jaal-Yantra-Textiles/v2/issues/1389) [#1404](https://github.com/Jaal-Yantra-Textiles/v2/issues/1404)
* **quotes:** show the tax, and stop calling a looked-up rate "indicative" ([#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439) S8, [#1447](https://github.com/Jaal-Yantra-Textiles/v2/issues/1447)) ([#1492](https://github.com/Jaal-Yantra-Textiles/v2/issues/1492)) ([1e52f99](https://github.com/Jaal-Yantra-Textiles/v2/commit/1e52f99b204b6caf8a3d65e9784bf846f7e5ccc8)), closes [#1438](https://github.com/Jaal-Yantra-Textiles/v2/issues/1438) [#22](https://github.com/Jaal-Yantra-Textiles/v2/issues/22) [#22](https://github.com/Jaal-Yantra-Textiles/v2/issues/22) [#1389](https://github.com/Jaal-Yantra-Textiles/v2/issues/1389)
* **quotes:** the buyer can move quantities, and the server re-prices ([#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439) S13) ([#1493](https://github.com/Jaal-Yantra-Textiles/v2/issues/1493)) ([fc87bb4](https://github.com/Jaal-Yantra-Textiles/v2/commit/fc87bb4f8b8114eb4dd537057053f399b65de7a5)), closes [#23](https://github.com/Jaal-Yantra-Textiles/v2/issues/23)
* **quotes:** the buyer quote page on apps/storefront too ([#1389](https://github.com/Jaal-Yantra-Textiles/v2/issues/1389) S4) ([#1427](https://github.com/Jaal-Yantra-Textiles/v2/issues/1427)) ([8437efb](https://github.com/Jaal-Yantra-Textiles/v2/commit/8437efbcc07caa88e67b1e44c699a9b3e161c7e2))
* **quote:** the DDP undertaking — three charges, entered as rates, honoured end to end ([#1447](https://github.com/Jaal-Yantra-Textiles/v2/issues/1447)) ([#1483](https://github.com/Jaal-Yantra-Textiles/v2/issues/1483)) ([345889c](https://github.com/Jaal-Yantra-Textiles/v2/commit/345889c4612ae0f2295caff8f0a38174023aace4)), closes [#1448](https://github.com/Jaal-Yantra-Textiles/v2/issues/1448) [#1446](https://github.com/Jaal-Yantra-Textiles/v2/issues/1446) [#21](https://github.com/Jaal-Yantra-Textiles/v2/issues/21)
* **partner-ui:** TipTap rich text block editor with add/delete blocks and image support ([#1406](https://github.com/Jaal-Yantra-Textiles/v2/issues/1406)) ([8bc06fc](https://github.com/Jaal-Yantra-Textiles/v2/commit/8bc06fc9750c32525ee3f9e2a5019d6a38a62a9a))
* **quotes:** two columns, the whole photo roll, and a dialled basket that can be bought ([#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439) S14) ([#1495](https://github.com/Jaal-Yantra-Textiles/v2/issues/1495)) ([dcc45b0](https://github.com/Jaal-Yantra-Textiles/v2/commit/dcc45b042af6dd5675ac9b4f64c8588140736254)), closes [#1493](https://github.com/Jaal-Yantra-Textiles/v2/issues/1493) [#1428](https://github.com/Jaal-Yantra-Textiles/v2/issues/1428)
* **quote:** wire buildProvenance — the maker section was written and imported by nothing ([#1474](https://github.com/Jaal-Yantra-Textiles/v2/issues/1474)) ([caea86c](https://github.com/Jaal-Yantra-Textiles/v2/commit/caea86cc266b819af3c6c017b6e2b3abff150ef0)), closes [#1448](https://github.com/Jaal-Yantra-Textiles/v2/issues/1448) [#1389](https://github.com/Jaal-Yantra-Textiles/v2/issues/1389) [#1438](https://github.com/Jaal-Yantra-Textiles/v2/issues/1438) [#1439](https://github.com/Jaal-Yantra-Textiles/v2/issues/1439) [#1463](https://github.com/Jaal-Yantra-Textiles/v2/issues/1463) [#1352](https://github.com/Jaal-Yantra-Textiles/v2/issues/1352) [#1441](https://github.com/Jaal-Yantra-Textiles/v2/issues/1441) [#1435](https://github.com/Jaal-Yantra-Textiles/v2/issues/1435) [pre-#1441](https://github.com/pre-/issues/1441) [#1448](https://github.com/Jaal-Yantra-Textiles/v2/issues/1448) [#1448](https://github.com/Jaal-Yantra-Textiles/v2/issues/1448) [#18](https://github.com/Jaal-Yantra-Textiles/v2/issues/18)

## [13.112.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.112.1...v13.112.2) (2026-08-20)


### Bug Fixes

* **mcp:** weight was silently stripped from every variant write, + bulk spec, assistant identity, orphan-store job ([#1393](https://github.com/Jaal-Yantra-Textiles/v2/issues/1393)) ([57faca4](https://github.com/Jaal-Yantra-Textiles/v2/commit/57faca41091a365f532eb11efbc26873d9572c9b)), closes [#1348](https://github.com/Jaal-Yantra-Textiles/v2/issues/1348) [#1392](https://github.com/Jaal-Yantra-Textiles/v2/issues/1392)

## [13.112.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.112.0...v13.112.1) (2026-08-20)


### Bug Fixes

* **partners:** summarize 502 + wrong-output — bound input, fix continuation ([#1391](https://github.com/Jaal-Yantra-Textiles/v2/issues/1391)) ([274344c](https://github.com/Jaal-Yantra-Textiles/v2/commit/274344cbd79ae66759bb1d8e89b29bd60f5224bf))

# [13.112.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.111.6...v13.112.0) (2026-08-20)


### Features

* **store:** public freight estimate for a bulk quantity ([#1390](https://github.com/Jaal-Yantra-Textiles/v2/issues/1390)) ([8d966e9](https://github.com/Jaal-Yantra-Textiles/v2/commit/8d966e9dbcbf5439aa857fbf1bec25141245329b)), closes [#1389](https://github.com/Jaal-Yantra-Textiles/v2/issues/1389) [#1389](https://github.com/Jaal-Yantra-Textiles/v2/issues/1389)

## [13.111.6](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.111.5...v13.111.6) (2026-08-20)


### Bug Fixes

* **fx:** fanout dropped quantity bounds, so tiers were base-currency only ([#1386](https://github.com/Jaal-Yantra-Textiles/v2/issues/1386)) ([5e477a1](https://github.com/Jaal-Yantra-Textiles/v2/commit/5e477a13d9f1602200a4bd4df0fce94cac7d3076))
* **production-runs:** serialise attach-media, stop losing concurrent uploads ([#1388](https://github.com/Jaal-Yantra-Textiles/v2/issues/1388)) ([a30c272](https://github.com/Jaal-Yantra-Textiles/v2/commit/a30c2721601b64c89991f35776c581233a7ceaab)), closes [#1387](https://github.com/Jaal-Yantra-Textiles/v2/issues/1387) [#1385](https://github.com/Jaal-Yantra-Textiles/v2/issues/1385)
* **partners:** update_store_product wrote nothing on every MCP call ([#1384](https://github.com/Jaal-Yantra-Textiles/v2/issues/1384)) ([1c9ad13](https://github.com/Jaal-Yantra-Textiles/v2/commit/1c9ad13b804499c32d7a296a451f1337dd968b3c)), closes [#1348](https://github.com/Jaal-Yantra-Textiles/v2/issues/1348)

## [13.111.5](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.111.4...v13.111.5) (2026-08-20)


### Performance Improvements

* **partners:** one workflow behind all four product-create routes ([#1380](https://github.com/Jaal-Yantra-Textiles/v2/issues/1380)) ([#1381](https://github.com/Jaal-Yantra-Textiles/v2/issues/1381)) ([ca74b52](https://github.com/Jaal-Yantra-Textiles/v2/commit/ca74b5207ed8eebf5958e15d7d0fe5d81450c4c1)), closes [#1370](https://github.com/Jaal-Yantra-Textiles/v2/issues/1370) [#1370](https://github.com/Jaal-Yantra-Textiles/v2/issues/1370) [#1306](https://github.com/Jaal-Yantra-Textiles/v2/issues/1306) [#1370](https://github.com/Jaal-Yantra-Textiles/v2/issues/1370) [#1370](https://github.com/Jaal-Yantra-Textiles/v2/issues/1370)

## [13.111.4](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.111.3...v13.111.4) (2026-08-20)


### Bug Fixes

* **messaging:** run-action modal + mirror attached media to design ([#1378](https://github.com/Jaal-Yantra-Textiles/v2/issues/1378)) ([ae1d57d](https://github.com/Jaal-Yantra-Textiles/v2/commit/ae1d57d9268b00362c4796c7b307158c495a6e0e))


### Performance Improvements

* **partners:** phase-time both partner product-create routes ([#1370](https://github.com/Jaal-Yantra-Textiles/v2/issues/1370)) ([#1379](https://github.com/Jaal-Yantra-Textiles/v2/issues/1379)) ([80d8e10](https://github.com/Jaal-Yantra-Textiles/v2/commit/80d8e10e00efbd5f8ab6087390ec531516718bab))

## [13.111.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.111.2...v13.111.3) (2026-08-20)


### Bug Fixes

* **messaging:** give the rejection-reason select item a non-empty value ([#1375](https://github.com/Jaal-Yantra-Textiles/v2/issues/1375)) ([abdf4f1](https://github.com/Jaal-Yantra-Textiles/v2/commit/abdf4f139bead2ecde4af52ee48da9adb813963c))
* **mcp:** validate required args before the confirm gate ([#1371](https://github.com/Jaal-Yantra-Textiles/v2/issues/1371)) ([#1376](https://github.com/Jaal-Yantra-Textiles/v2/issues/1376)) ([c691cd6](https://github.com/Jaal-Yantra-Textiles/v2/commit/c691cd6b67106272bbce7986ea73d81eff7f4291)), closes [#1348](https://github.com/Jaal-Yantra-Textiles/v2/issues/1348)


### Performance Improvements

* **partners:** cut the variants/batch response enrichment, which was 97% of the save ([#1374](https://github.com/Jaal-Yantra-Textiles/v2/issues/1374)) ([a27ac5f](https://github.com/Jaal-Yantra-Textiles/v2/commit/a27ac5f391ce8be115701a3760da792d6c85f434)), closes [#1369](https://github.com/Jaal-Yantra-Textiles/v2/issues/1369) [#1372](https://github.com/Jaal-Yantra-Textiles/v2/issues/1372)

## [13.111.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.111.1...v13.111.2) (2026-08-20)


### Performance Improvements

* **partners:** phase-time the slow variants/batch save, batch its N+1 ([#1369](https://github.com/Jaal-Yantra-Textiles/v2/issues/1369)) ([5e288f4](https://github.com/Jaal-Yantra-Textiles/v2/commit/5e288f41883ecbf3d2bd5293c7dc20f6f300679e))

## [13.111.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.111.0...v13.111.1) (2026-08-20)


### Bug Fixes

* the FX fanout that OOM-killed prod twice, and the prices it never set ([#1368](https://github.com/Jaal-Yantra-Textiles/v2/issues/1368)) ([7f2c67d](https://github.com/Jaal-Yantra-Textiles/v2/commit/7f2c67dd7b23fbc26556143bf5c47fd7af18bb5c))

# [13.111.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.110.0...v13.111.0) (2026-08-19)


### Features

* one add-to-cart, and the choices where the decision is made ([#1365](https://github.com/Jaal-Yantra-Textiles/v2/issues/1365)) ([#1367](https://github.com/Jaal-Yantra-Textiles/v2/issues/1367)) ([3b864bf](https://github.com/Jaal-Yantra-Textiles/v2/commit/3b864bf488d022c254314b0073e47cf4ff6bce2e)), closes [#1349](https://github.com/Jaal-Yantra-Textiles/v2/issues/1349) [nextjs-starter-medusa#12](https://github.com/nextjs-starter-medusa/issues/12) [nextjs-starter-medusa#12](https://github.com/nextjs-starter-medusa/issues/12)

# [13.110.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.109.0...v13.110.0) (2026-08-19)


### Bug Fixes

* **storefront:** a published spec could never reach the product page ([#1360](https://github.com/Jaal-Yantra-Textiles/v2/issues/1360)) ([609aab3](https://github.com/Jaal-Yantra-Textiles/v2/commit/609aab385ef4179c3f798b14c776629947cbc3a4)), closes [#1338](https://github.com/Jaal-Yantra-Textiles/v2/issues/1338) [#1356](https://github.com/Jaal-Yantra-Textiles/v2/issues/1356) [#1351](https://github.com/Jaal-Yantra-Textiles/v2/issues/1351) [starter#10](https://github.com/starter/issues/10)
* **product-spec:** the editor made a blank row it could not save ([#1361](https://github.com/Jaal-Yantra-Textiles/v2/issues/1361)) ([5e8a5c4](https://github.com/Jaal-Yantra-Textiles/v2/commit/5e8a5c40333b3aaf2d89055fbfaa125a0c4d2651)), closes [#1348](https://github.com/Jaal-Yantra-Textiles/v2/issues/1348) [#1356](https://github.com/Jaal-Yantra-Textiles/v2/issues/1356) [#1351](https://github.com/Jaal-Yantra-Textiles/v2/issues/1351)
* **crm:** wind the CRM's clock — schedule the engagement sweep ([#1359](https://github.com/Jaal-Yantra-Textiles/v2/issues/1359)) ([7945842](https://github.com/Jaal-Yantra-Textiles/v2/commit/79458427661b45c53bfd17fc4de47375665e0576)), closes [#1355](https://github.com/Jaal-Yantra-Textiles/v2/issues/1355)


### Features

* **partner-mcp:** add storefront page-block write tools ([#1363](https://github.com/Jaal-Yantra-Textiles/v2/issues/1363)) ([0fb14e2](https://github.com/Jaal-Yantra-Textiles/v2/commit/0fb14e299e412dfc1f90ff86c4852ed7801bcd55))
* **admin:** create a product into a partner's store, on the record ([#1362](https://github.com/Jaal-Yantra-Textiles/v2/issues/1362)) ([1d02925](https://github.com/Jaal-Yantra-Textiles/v2/commit/1d029258421c6bc05ef873e7f6da5e7721897c47)), closes [#1348](https://github.com/Jaal-Yantra-Textiles/v2/issues/1348) [#1356](https://github.com/Jaal-Yantra-Textiles/v2/issues/1356)
* **assistant:** cross-conversation context cache for AI assistants ([#1345](https://github.com/Jaal-Yantra-Textiles/v2/issues/1345)) ([7ae1c7d](https://github.com/Jaal-Yantra-Textiles/v2/commit/7ae1c7d464f01ba1e48fff628a6002ea5568c059))
* **admin:** run actions from the WhatsApp messaging inbox ([#1358](https://github.com/Jaal-Yantra-Textiles/v2/issues/1358)) ([f063197](https://github.com/Jaal-Yantra-Textiles/v2/commit/f0631975494e4163b8f573b577c4193f93062aab))
* send a partner ONE material, not the whole design — and a detail band below the gallery ([#1364](https://github.com/Jaal-Yantra-Textiles/v2/issues/1364), [#1365](https://github.com/Jaal-Yantra-Textiles/v2/issues/1365)) ([#1366](https://github.com/Jaal-Yantra-Textiles/v2/issues/1366)) ([25ce82e](https://github.com/Jaal-Yantra-Textiles/v2/commit/25ce82e1e882a2325f14abfa5f58e90a7504eb4e)), closes [#1314](https://github.com/Jaal-Yantra-Textiles/v2/issues/1314) [#1358](https://github.com/Jaal-Yantra-Textiles/v2/issues/1358) [#826](https://github.com/Jaal-Yantra-Textiles/v2/issues/826) [#1361](https://github.com/Jaal-Yantra-Textiles/v2/issues/1361) [#1314](https://github.com/Jaal-Yantra-Textiles/v2/issues/1314) [#1360](https://github.com/Jaal-Yantra-Textiles/v2/issues/1360) [#1338](https://github.com/Jaal-Yantra-Textiles/v2/issues/1338)

# [13.109.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.108.0...v13.109.0) (2026-08-19)


### Bug Fixes

* **product-spec:** host the spec editors inside their modal provider ([#1352](https://github.com/Jaal-Yantra-Textiles/v2/issues/1352)) ([f6b25c9](https://github.com/Jaal-Yantra-Textiles/v2/commit/f6b25c99a17223a68df3207bef19a4afe18694de)), closes [#1349](https://github.com/Jaal-Yantra-Textiles/v2/issues/1349) [#1351](https://github.com/Jaal-Yantra-Textiles/v2/issues/1351)


### Features

* **crm:** make the CRM usable — leads, pipeline stages, activity timeline, MCP tools, capture extension ([#1354](https://github.com/Jaal-Yantra-Textiles/v2/issues/1354)) ([de7a0e7](https://github.com/Jaal-Yantra-Textiles/v2/commit/de7a0e704179812cfedddc3951b4f7df8483ae49)), closes [#1348](https://github.com/Jaal-Yantra-Textiles/v2/issues/1348) [#1306](https://github.com/Jaal-Yantra-Textiles/v2/issues/1306)
* **product-spec:** partner-defined option groups, and a CRM contact screen you can read ([#1357](https://github.com/Jaal-Yantra-Textiles/v2/issues/1357)) ([9b5d203](https://github.com/Jaal-Yantra-Textiles/v2/commit/9b5d203e175caafc457a8509abf79fd2cdcec20f)), closes [#1348](https://github.com/Jaal-Yantra-Textiles/v2/issues/1348) [#9](https://github.com/Jaal-Yantra-Textiles/v2/issues/9) [#1352](https://github.com/Jaal-Yantra-Textiles/v2/issues/1352)

# [13.108.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.107.0...v13.108.0) (2026-08-18)


### Features

* **product-spec:** read/edit split on both surfaces, and made-to-order on the storefront ([#1349](https://github.com/Jaal-Yantra-Textiles/v2/issues/1349)) ([#1349](https://github.com/Jaal-Yantra-Textiles/v2/issues/1349)) ([146ad42](https://github.com/Jaal-Yantra-Textiles/v2/commit/146ad42e4e0db731ba0f1a519abc20746a604c91)), closes [#1342](https://github.com/Jaal-Yantra-Textiles/v2/issues/1342) [starter#8](https://github.com/starter/issues/8)

# [13.107.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.106.0...v13.107.0) (2026-08-18)


### Bug Fixes

* **mcp:** make create_storefront_page satisfy its own route ([#1348](https://github.com/Jaal-Yantra-Textiles/v2/issues/1348)) ([61889e3](https://github.com/Jaal-Yantra-Textiles/v2/commit/61889e33110d07b1ae261078487ee7f1cdecbf04))


### Features

* **mcp:** expose the production spec as tools on both assistants ([#1346](https://github.com/Jaal-Yantra-Textiles/v2/issues/1346)) ([#1347](https://github.com/Jaal-Yantra-Textiles/v2/issues/1347)) ([9f0c8dd](https://github.com/Jaal-Yantra-Textiles/v2/commit/9f0c8dd02de819a386bd4436818810e90c82d05d)), closes [#1342](https://github.com/Jaal-Yantra-Textiles/v2/issues/1342) [#1315](https://github.com/Jaal-Yantra-Textiles/v2/issues/1315)

# [13.106.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.105.0...v13.106.0) (2026-08-18)


### Bug Fixes

* **partner-assistant:** hand an approved tool's real result back to the model ([#1341](https://github.com/Jaal-Yantra-Textiles/v2/issues/1341)) ([b0b67a7](https://github.com/Jaal-Yantra-Textiles/v2/commit/b0b67a724f9560d313fae7f25a210938003d25e8))
* **flows:** prevent duplicate cart-abandoned sends with distributed locks ([#1340](https://github.com/Jaal-Yantra-Textiles/v2/issues/1340)) ([8173e66](https://github.com/Jaal-Yantra-Textiles/v2/commit/8173e661659f78aa3a5fd33303dd977177bc2ce4)), closes [#1334](https://github.com/Jaal-Yantra-Textiles/v2/issues/1334) [#1334](https://github.com/Jaal-Yantra-Textiles/v2/issues/1334)


### Features

* **partner-products:** partner-authored production spec (weave, palette, custom fields) ([#1342](https://github.com/Jaal-Yantra-Textiles/v2/issues/1342)) ([5e857da](https://github.com/Jaal-Yantra-Textiles/v2/commit/5e857da2edeb795ca5d33c6642705d2d35cb78a2)), closes [#859](https://github.com/Jaal-Yantra-Textiles/v2/issues/859)

# [13.105.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.104.0...v13.105.0) (2026-08-18)


### Bug Fixes

* **email:** suppress known-bot recipients at every provider ([#1333](https://github.com/Jaal-Yantra-Textiles/v2/issues/1333)) ([#1337](https://github.com/Jaal-Yantra-Textiles/v2/issues/1337)) ([cb555d8](https://github.com/Jaal-Yantra-Textiles/v2/commit/cb555d8da1bd389a139bcb74a7a7a67592b3f86a)), closes [#1208](https://github.com/Jaal-Yantra-Textiles/v2/issues/1208)


### Features

* **storefront:** surface revalidate failures, guard theme drift, and let the assistant build pages ([#1338](https://github.com/Jaal-Yantra-Textiles/v2/issues/1338)) ([5608f27](https://github.com/Jaal-Yantra-Textiles/v2/commit/5608f270bff7d3de2ab11f5b7f01a5375b76d3a0)), closes [nextjs-starter-medusa#7](https://github.com/nextjs-starter-medusa/issues/7)

# [13.104.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.103.2...v13.104.0) (2026-08-17)


### Bug Fixes

* **theme:** add a Center gallery position, the only one that keeps the product page readable ([#1325](https://github.com/Jaal-Yantra-Textiles/v2/issues/1325)) ([de70b8c](https://github.com/Jaal-Yantra-Textiles/v2/commit/de70b8c2cd6f193a806e8af797460e09e841ad89))


### Features

* **mcp:** expose social post tools and filter create-post UI to social platforms ([#1336](https://github.com/Jaal-Yantra-Textiles/v2/issues/1336)) ([891af8a](https://github.com/Jaal-Yantra-Textiles/v2/commit/891af8a290cdc5fc8e28329d9c4518de0a09dc26))

## [13.103.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.103.1...v13.103.2) (2026-08-17)


### Bug Fixes

* **production-policy:** show the rules that are in force, not just the stored ones ([#1324](https://github.com/Jaal-Yantra-Textiles/v2/issues/1324)) ([cdb2dcd](https://github.com/Jaal-Yantra-Textiles/v2/commit/cdb2dcd38f5f7381332fe72587e9e3d5edfd372e)), closes [#1280](https://github.com/Jaal-Yantra-Textiles/v2/issues/1280)

## [13.103.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.103.0...v13.103.1) (2026-08-17)


### Bug Fixes

* **deployment:** read Cloudflare credentials from a platform row, not env ([#1323](https://github.com/Jaal-Yantra-Textiles/v2/issues/1323)) ([bb78d2b](https://github.com/Jaal-Yantra-Textiles/v2/commit/bb78d2b493692bc09088dffe9a4a602b53fd275e))

# [13.103.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.102.0...v13.103.0) (2026-08-17)


### Features

* **partner-assistant:** build products from photos shared in chat ([#1322](https://github.com/Jaal-Yantra-Textiles/v2/issues/1322)) ([2702297](https://github.com/Jaal-Yantra-Textiles/v2/commit/2702297d0d5366f846d565b99e060e4c555f0e7b)), closes [#769](https://github.com/Jaal-Yantra-Textiles/v2/issues/769)

# [13.102.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.101.1...v13.102.0) (2026-08-17)


### Bug Fixes

* **shipping:** the LIVE tracking path also called a registered pickup a collection ([#1321](https://github.com/Jaal-Yantra-Textiles/v2/issues/1321)) ([8a2c93d](https://github.com/Jaal-Yantra-Textiles/v2/commit/8a2c93d92cbfe393bb26e683b6a85229c9254bdf)), closes [#1319](https://github.com/Jaal-Yantra-Textiles/v2/issues/1319) [#1285](https://github.com/Jaal-Yantra-Textiles/v2/issues/1285)


### Features

* **mcp:** settings screen for OAuth authorizations ([#1309](https://github.com/Jaal-Yantra-Textiles/v2/issues/1309)) ([#1320](https://github.com/Jaal-Yantra-Textiles/v2/issues/1320)) ([a8f45c5](https://github.com/Jaal-Yantra-Textiles/v2/commit/a8f45c5a83c8f589622963d05e92e4e928366557)), closes [#1318](https://github.com/Jaal-Yantra-Textiles/v2/issues/1318) [#1306](https://github.com/Jaal-Yantra-Textiles/v2/issues/1306)

## [13.101.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.101.0...v13.101.1) (2026-08-17)


### Bug Fixes

* **shipping:** never email empty tracking, and stop calling a registered pickup a collection ([#1319](https://github.com/Jaal-Yantra-Textiles/v2/issues/1319)) ([f5a5f8e](https://github.com/Jaal-Yantra-Textiles/v2/commit/f5a5f8e460d1aea3dbbcdf76f7f1c7348308444d)), closes [#1314](https://github.com/Jaal-Yantra-Textiles/v2/issues/1314) [#1285](https://github.com/Jaal-Yantra-Textiles/v2/issues/1285)

# [13.101.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.100.1...v13.101.0) (2026-08-17)


### Features

* **mcp:** OAuth 2.1 + PKCE front door for the Admin MCP ([#1306](https://github.com/Jaal-Yantra-Textiles/v2/issues/1306) Track B) ([#1318](https://github.com/Jaal-Yantra-Textiles/v2/issues/1318)) ([cddd8b7](https://github.com/Jaal-Yantra-Textiles/v2/commit/cddd8b7add6450c361db1a9733f0b6f3f43be4a4)), closes [#1310](https://github.com/Jaal-Yantra-Textiles/v2/issues/1310) [#1310](https://github.com/Jaal-Yantra-Textiles/v2/issues/1310)

## [13.100.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.100.0...v13.100.1) (2026-08-17)


### Bug Fixes

* **ops:** make align_provider actually write, and give admins carrier tracking ([#1317](https://github.com/Jaal-Yantra-Textiles/v2/issues/1317)) ([d2bfc6c](https://github.com/Jaal-Yantra-Textiles/v2/commit/d2bfc6c6a2d47fd0244af74f8921c46727bcb74d)), closes [#83](https://github.com/Jaal-Yantra-Textiles/v2/issues/83) [#1285](https://github.com/Jaal-Yantra-Textiles/v2/issues/1285) [#4175751](https://github.com/Jaal-Yantra-Textiles/v2/issues/4175751) [#1285](https://github.com/Jaal-Yantra-Textiles/v2/issues/1285)

# [13.100.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.99.0...v13.100.0) (2026-08-17)


### Bug Fixes

* **assistant:** carry a widened tool slice across turns on the admin chat ([#1316](https://github.com/Jaal-Yantra-Textiles/v2/issues/1316)) ([c554718](https://github.com/Jaal-Yantra-Textiles/v2/commit/c5547180b6f203f7cdfa2b9622fee63211835451)), closes [#1315](https://github.com/Jaal-Yantra-Textiles/v2/issues/1315)


### Features

* **mcp:** per-ask tool slicing for the partner assistant ([#1315](https://github.com/Jaal-Yantra-Textiles/v2/issues/1315)) ([843e5ca](https://github.com/Jaal-Yantra-Textiles/v2/commit/843e5ca7367d6bdceba7ec82534a7ca3720c44e4))

# [13.99.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.98.0...v13.99.0) (2026-08-17)


### Features

* **ops:** resend-shipment-email — correct a customer's stale tracking number ([#1314](https://github.com/Jaal-Yantra-Textiles/v2/issues/1314)) ([97f30e1](https://github.com/Jaal-Yantra-Textiles/v2/commit/97f30e131540dddc955acba1c2d4c2993eb4e0f9))

# [13.98.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.97.0...v13.98.0) (2026-08-16)


### Bug Fixes

* **assistant:** render message parts in order, not text-then-tools ([#1312](https://github.com/Jaal-Yantra-Textiles/v2/issues/1312)) ([e2b1044](https://github.com/Jaal-Yantra-Textiles/v2/commit/e2b1044d7b9511b93701f58e65d2d8726d41a4eb))
* **shipping:** send the promised tracking mail when a replacement AWB is attached ([#1313](https://github.com/Jaal-Yantra-Textiles/v2/issues/1313)) ([defc651](https://github.com/Jaal-Yantra-Textiles/v2/commit/defc6512f84b968bacceb9ff27aab7a20eb489e9))


### Features

* **mcp:** make the `write` scope rung real, and enforce tiers per route ([#1306](https://github.com/Jaal-Yantra-Textiles/v2/issues/1306)) ([#1310](https://github.com/Jaal-Yantra-Textiles/v2/issues/1310)) ([2b1a8cc](https://github.com/Jaal-Yantra-Textiles/v2/commit/2b1a8cc5c18e5b514a3cdc646839441aa5fe5f65))

# [13.97.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.96.0...v13.97.0) (2026-08-16)


### Features

* **admin:** manage partner storefront custom domain via drawer + action menu ([#1311](https://github.com/Jaal-Yantra-Textiles/v2/issues/1311)) ([75aabb0](https://github.com/Jaal-Yantra-Textiles/v2/commit/75aabb0e719c2abb37eab8221c95336ff9466c55))

# [13.96.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.95.0...v13.96.0) (2026-08-16)


### Features

* **inventory-orders:** show raw_material thumbnails in order-lines grid and item details modal ([#1307](https://github.com/Jaal-Yantra-Textiles/v2/issues/1307)) ([4639ce9](https://github.com/Jaal-Yantra-Textiles/v2/commit/4639ce9ad1d93b8fc7d42b4a09a200572a0ba5de))

# [13.95.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.94.0...v13.95.0) (2026-08-15)


### Features

* **mcp:** admin settings UI for per-credential MCP scopes ([#1306](https://github.com/Jaal-Yantra-Textiles/v2/issues/1306)) ([#1309](https://github.com/Jaal-Yantra-Textiles/v2/issues/1309)) ([5012d1b](https://github.com/Jaal-Yantra-Textiles/v2/commit/5012d1b937965f12b7189f28c1e82524367b7bb3))

# [13.94.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.93.0...v13.94.0) (2026-08-15)


### Features

* **mcp:** per-credential scopes for the admin MCP surface ([#1306](https://github.com/Jaal-Yantra-Textiles/v2/issues/1306)) ([#1308](https://github.com/Jaal-Yantra-Textiles/v2/issues/1308)) ([583bc44](https://github.com/Jaal-Yantra-Textiles/v2/commit/583bc44c7e7641d978512cd9955d5a18944bf589))

# [13.93.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.92.1...v13.93.0) (2026-08-15)


### Features

* **order-design:** add View Design dropdown action to order design widget ([#1303](https://github.com/Jaal-Yantra-Textiles/v2/issues/1303)) ([a1e3849](https://github.com/Jaal-Yantra-Textiles/v2/commit/a1e3849e003db7b1f73e14f3ee35f588c8838839))
* **mcp:** expose route-level filters on admin + partner tool registries ([#1299](https://github.com/Jaal-Yantra-Textiles/v2/issues/1299)) ([37fba30](https://github.com/Jaal-Yantra-Textiles/v2/commit/37fba305b1184cbc78696f5377db51f988f4af7e))
* **mcp:** expose route-level filters on admin + partner tool registries ([#1300](https://github.com/Jaal-Yantra-Textiles/v2/issues/1300)) ([df124e9](https://github.com/Jaal-Yantra-Textiles/v2/commit/df124e9c9ea22b4bd0b33bac054cf78acf895547))
* **bluedart:** gate the provider on BLUE_DART_PROVIDER_ENABLED ([#1285](https://github.com/Jaal-Yantra-Textiles/v2/issues/1285)) ([#1302](https://github.com/Jaal-Yantra-Textiles/v2/issues/1302)) ([6a828b8](https://github.com/Jaal-Yantra-Textiles/v2/commit/6a828b805c25b2abb76f2c984f1a872055ef0eaa)), closes [#1301](https://github.com/Jaal-Yantra-Textiles/v2/issues/1301) [#1297](https://github.com/Jaal-Yantra-Textiles/v2/issues/1297)
* **ops:** order fulfillment-data cleanup + courier-changed email jobs ([#1285](https://github.com/Jaal-Yantra-Textiles/v2/issues/1285)) ([#1304](https://github.com/Jaal-Yantra-Textiles/v2/issues/1304)) ([f3ccb0f](https://github.com/Jaal-Yantra-Textiles/v2/commit/f3ccb0ffdaf2747d3181e75c68a07ec55a25737a)), closes [#1293](https://github.com/Jaal-Yantra-Textiles/v2/issues/1293)
* **billing:** record externally-booked freight with FX conversion ([#1285](https://github.com/Jaal-Yantra-Textiles/v2/issues/1285)) ([#1305](https://github.com/Jaal-Yantra-Textiles/v2/issues/1305)) ([f0d15a7](https://github.com/Jaal-Yantra-Textiles/v2/commit/f0d15a7e9f4cd848bcd2626770d020e6acea41fb))
* **bluedart:** register Blue Dart as a fulfillment provider ([#1285](https://github.com/Jaal-Yantra-Textiles/v2/issues/1285)) ([#1297](https://github.com/Jaal-Yantra-Textiles/v2/issues/1297)) ([09b9696](https://github.com/Jaal-Yantra-Textiles/v2/commit/09b9696e9dd1727e7297030c2d0e336cd62be6a6)), closes [#1286](https://github.com/Jaal-Yantra-Textiles/v2/issues/1286) [#1223](https://github.com/Jaal-Yantra-Textiles/v2/issues/1223)

## [13.92.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.92.0...v13.92.1) (2026-08-14)


### Bug Fixes

* **bluedart:** send the pickup address, declare parcels as NonDox ([#1285](https://github.com/Jaal-Yantra-Textiles/v2/issues/1285)) ([#1296](https://github.com/Jaal-Yantra-Textiles/v2/issues/1296)) ([74b247d](https://github.com/Jaal-Yantra-Textiles/v2/commit/74b247dd74cefd91044b82eb046bffdf19b3c917))

# [13.92.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.91.0...v13.92.0) (2026-08-14)


### Bug Fixes

* **bluedart:** legalise CreditReferenceNo, and assert every field limit locally ([#1285](https://github.com/Jaal-Yantra-Textiles/v2/issues/1285)) ([#1295](https://github.com/Jaal-Yantra-Textiles/v2/issues/1295)) ([286fe7d](https://github.com/Jaal-Yantra-Textiles/v2/commit/286fe7d020e8988304e3c2800eaef245e0ab5bfc))
* **bluedart:** send a real shipper address, and fit both addresses to the field caps ([#1285](https://github.com/Jaal-Yantra-Textiles/v2/issues/1285)) ([#1293](https://github.com/Jaal-Yantra-Textiles/v2/issues/1293)) ([cc349ed](https://github.com/Jaal-Yantra-Textiles/v2/commit/cc349eda2c85a03aaa41c7d288fedd4a807350a3)), closes [#31](https://github.com/Jaal-Yantra-Textiles/v2/issues/31)


### Features

* **shipping:** attach and detach an externally-booked AWB ([#1285](https://github.com/Jaal-Yantra-Textiles/v2/issues/1285)) ([#1294](https://github.com/Jaal-Yantra-Textiles/v2/issues/1294)) ([59d01c2](https://github.com/Jaal-Yantra-Textiles/v2/commit/59d01c2c7abf965919c66a25ae0ea8d9176621ae)), closes [#1286](https://github.com/Jaal-Yantra-Textiles/v2/issues/1286) [#1225](https://github.com/Jaal-Yantra-Textiles/v2/issues/1225)
* **billing:** bill platform shipping per fulfillment, not per order ([#1285](https://github.com/Jaal-Yantra-Textiles/v2/issues/1285)) ([#1292](https://github.com/Jaal-Yantra-Textiles/v2/issues/1292)) ([46d5ed9](https://github.com/Jaal-Yantra-Textiles/v2/commit/46d5ed987ce0a4377328a342b3f0f8e8e81b9465))

# [13.91.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.90.1...v13.91.0) (2026-08-14)


### Bug Fixes

* **ops:** make run-backfill follow the live service, not the newest task def ([#1290](https://github.com/Jaal-Yantra-Textiles/v2/issues/1290)) ([a23913d](https://github.com/Jaal-Yantra-Textiles/v2/commit/a23913d5413e601df81904223403e9aa5a5bb46f)), closes [#1285](https://github.com/Jaal-Yantra-Textiles/v2/issues/1285)
* **billing:** reverse the platform shipping charge when a waybill is cancelled ([#1285](https://github.com/Jaal-Yantra-Textiles/v2/issues/1285)) ([#1291](https://github.com/Jaal-Yantra-Textiles/v2/issues/1291)) ([18d6ea2](https://github.com/Jaal-Yantra-Textiles/v2/commit/18d6ea2f46e10dc392d9cba2b93a53b17de9927c))


### Features

* **catalog:** bulk product + variant + inventory updates on both MCP surfaces ([#1287](https://github.com/Jaal-Yantra-Textiles/v2/issues/1287)) ([#1288](https://github.com/Jaal-Yantra-Textiles/v2/issues/1288)) ([48e99ac](https://github.com/Jaal-Yantra-Textiles/v2/commit/48e99ac98fe12b07acae38a3f16de8eff450e6cb)), closes [#843](https://github.com/Jaal-Yantra-Textiles/v2/issues/843)

## [13.90.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.90.0...v13.90.1) (2026-08-13)


### Bug Fixes

* **security:** encrypt and redact carrier shipping-account credentials ([#1285](https://github.com/Jaal-Yantra-Textiles/v2/issues/1285)) ([#1289](https://github.com/Jaal-Yantra-Textiles/v2/issues/1289)) ([2178661](https://github.com/Jaal-Yantra-Textiles/v2/commit/217866179c24231ce144cb1c0a77328a0b7b9265))

# [13.90.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.89.1...v13.90.0) (2026-08-13)


### Features

* **shipping:** cancel a carrier waybill end-to-end + Blue Dart provider ([#1285](https://github.com/Jaal-Yantra-Textiles/v2/issues/1285)) ([#1286](https://github.com/Jaal-Yantra-Textiles/v2/issues/1286)) ([08ae67f](https://github.com/Jaal-Yantra-Textiles/v2/commit/08ae67fa5781569abee62562e863abeaedf87e39)), closes [#649](https://github.com/Jaal-Yantra-Textiles/v2/issues/649)

## [13.89.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.89.0...v13.89.1) (2026-08-12)


### Bug Fixes

* **tests:** repair two CI-failing integration specs (shard 6 + shard 8) ([#1284](https://github.com/Jaal-Yantra-Textiles/v2/issues/1284)) ([fe90aa3](https://github.com/Jaal-Yantra-Textiles/v2/commit/fe90aa3b8110ea9e30afc6a25a60ea708ce7a1b4)), closes [#1206](https://github.com/Jaal-Yantra-Textiles/v2/issues/1206)

# [13.89.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.88.2...v13.89.0) (2026-08-12)


### Bug Fixes

* **whatsapp:** resize outbound images, and stop the cap counting reminders Meta refused ([#1279](https://github.com/Jaal-Yantra-Textiles/v2/issues/1279)) ([#1282](https://github.com/Jaal-Yantra-Textiles/v2/issues/1282)) ([063fcb4](https://github.com/Jaal-Yantra-Textiles/v2/commit/063fcb496710720b0f7bd194ea2d3d965f51fee8))
* **inventory:** schedule the divergence check, and stop swallowing a failed stock rollback ([#1259](https://github.com/Jaal-Yantra-Textiles/v2/issues/1259)) ([#1281](https://github.com/Jaal-Yantra-Textiles/v2/issues/1281)) ([7bf654c](https://github.com/Jaal-Yantra-Textiles/v2/commit/7bf654c2be2188e7d8d6cd9cff0528c1e0b6de1a)), closes [#1260](https://github.com/Jaal-Yantra-Textiles/v2/issues/1260)


### Features

* **production-runs:** give parked runs an admin escalation, and the escalation a delivery ([#1279](https://github.com/Jaal-Yantra-Textiles/v2/issues/1279)) ([#1283](https://github.com/Jaal-Yantra-Textiles/v2/issues/1283)) ([3c3fbff](https://github.com/Jaal-Yantra-Textiles/v2/commit/3c3fbffcd43093085e74ec1dc6544c400487326b)), closes [#1093](https://github.com/Jaal-Yantra-Textiles/v2/issues/1093)

## [13.88.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.88.1...v13.88.2) (2026-08-12)


### Bug Fixes

* **partner-ui:** stop the auto-accept switch promising what the platform won't do ([#1280](https://github.com/Jaal-Yantra-Textiles/v2/issues/1280)) ([af39d43](https://github.com/Jaal-Yantra-Textiles/v2/commit/af39d437723fa44ad60a82163a04eac448a14ac9)), closes [#1228](https://github.com/Jaal-Yantra-Textiles/v2/issues/1228) [#1274](https://github.com/Jaal-Yantra-Textiles/v2/issues/1274)

## [13.88.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.88.0...v13.88.1) (2026-08-12)


### Bug Fixes

* **partner-ui:** give a genuine shortfall a control instead of a 400 ([#1271](https://github.com/Jaal-Yantra-Textiles/v2/issues/1271)) ([#1276](https://github.com/Jaal-Yantra-Textiles/v2/issues/1276)) ([fcbd910](https://github.com/Jaal-Yantra-Textiles/v2/commit/fcbd910977e6df951930879edee2956611c15777)), closes [#1262](https://github.com/Jaal-Yantra-Textiles/v2/issues/1262)
* **designs:** key the create-run drawer's template selection by id ([#1272](https://github.com/Jaal-Yantra-Textiles/v2/issues/1272)) ([#1275](https://github.com/Jaal-Yantra-Textiles/v2/issues/1275)) ([47c395a](https://github.com/Jaal-Yantra-Textiles/v2/commit/47c395afbb03e71b3ff65a61d7abc7fdb27a8b48)), closes [#1261](https://github.com/Jaal-Yantra-Textiles/v2/issues/1261) [#1267](https://github.com/Jaal-Yantra-Textiles/v2/issues/1267) [#1269](https://github.com/Jaal-Yantra-Textiles/v2/issues/1269) [#1262](https://github.com/Jaal-Yantra-Textiles/v2/issues/1262) [#1267](https://github.com/Jaal-Yantra-Textiles/v2/issues/1267) [#1268](https://github.com/Jaal-Yantra-Textiles/v2/issues/1268)
* **designs:** make produce_designs actually dispatch, per design ([#1263](https://github.com/Jaal-Yantra-Textiles/v2/issues/1263)) ([#1278](https://github.com/Jaal-Yantra-Textiles/v2/issues/1278)) ([7be211c](https://github.com/Jaal-Yantra-Textiles/v2/commit/7be211c597f6f68f96544380b6119c4a83fd2e26)), closes [#1261](https://github.com/Jaal-Yantra-Textiles/v2/issues/1261) [#1261](https://github.com/Jaal-Yantra-Textiles/v2/issues/1261) [post-#1262](https://github.com/post-/issues/1262)
* **partner-ui:** stray 0 where a zero cost belongs, + the design-summary coverage [#1274](https://github.com/Jaal-Yantra-Textiles/v2/issues/1274) skipped ([#1277](https://github.com/Jaal-Yantra-Textiles/v2/issues/1277)) ([c728c88](https://github.com/Jaal-Yantra-Textiles/v2/commit/c728c88b4fa6b6e08da64e3d1454463c951f6c0d)), closes [#1199](https://github.com/Jaal-Yantra-Textiles/v2/issues/1199)

# [13.88.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.87.3...v13.88.0) (2026-08-12)


### Features

* **partner-ui:** design pictures + stable loading in orders, run-policy settings, auto-drafted payouts ([#1274](https://github.com/Jaal-Yantra-Textiles/v2/issues/1274)) ([646a2eb](https://github.com/Jaal-Yantra-Textiles/v2/commit/646a2eb0beaa2ae8ad0af04fdaed2decf7676777))

## [13.87.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.87.2...v13.87.3) (2026-08-12)


### Bug Fixes

* **production:** let an approval say which templates it means, and stop a failed dispatch from erasing it ([#1268](https://github.com/Jaal-Yantra-Textiles/v2/issues/1268)) ([#1269](https://github.com/Jaal-Yantra-Textiles/v2/issues/1269)) ([de03cd6](https://github.com/Jaal-Yantra-Textiles/v2/commit/de03cd62c46c0126047e27a636e292fa1b936162)), closes [#1262](https://github.com/Jaal-Yantra-Textiles/v2/issues/1262) [#1265](https://github.com/Jaal-Yantra-Textiles/v2/issues/1265) [#1261](https://github.com/Jaal-Yantra-Textiles/v2/issues/1261) [#1261](https://github.com/Jaal-Yantra-Textiles/v2/issues/1261)
* **production:** move the dispatch callers onto template ids, and close the test gap ([#1265](https://github.com/Jaal-Yantra-Textiles/v2/issues/1265)) ([#1267](https://github.com/Jaal-Yantra-Textiles/v2/issues/1267)) ([9829ee8](https://github.com/Jaal-Yantra-Textiles/v2/commit/9829ee83bd2f36926ae36eb0a49ee9fe91416b82)), closes [#1262](https://github.com/Jaal-Yantra-Textiles/v2/issues/1262) [#1262](https://github.com/Jaal-Yantra-Textiles/v2/issues/1262) [#1248](https://github.com/Jaal-Yantra-Textiles/v2/issues/1248)
* **designs:** stop stripping the template selection for auto-populated assignments ([#1270](https://github.com/Jaal-Yantra-Textiles/v2/issues/1270)) ([2dd1b08](https://github.com/Jaal-Yantra-Textiles/v2/commit/2dd1b08eb51091dc84d65bbda750ca38d124a82d)), closes [#1261](https://github.com/Jaal-Yantra-Textiles/v2/issues/1261) [#1268](https://github.com/Jaal-Yantra-Textiles/v2/issues/1268)

## [13.87.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.87.1...v13.87.2) (2026-08-12)


### Bug Fixes

* **production:** record which templates a run was dispatched with ([#1266](https://github.com/Jaal-Yantra-Textiles/v2/issues/1266)) ([da17ac7](https://github.com/Jaal-Yantra-Textiles/v2/commit/da17ac73cba2a3ac8e0390680fa1506985d67b62)), closes [#1261](https://github.com/Jaal-Yantra-Textiles/v2/issues/1261) [#1261](https://github.com/Jaal-Yantra-Textiles/v2/issues/1261) [#1262](https://github.com/Jaal-Yantra-Textiles/v2/issues/1262) [#1265](https://github.com/Jaal-Yantra-Textiles/v2/issues/1265)

## [13.87.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.87.0...v13.87.1) (2026-08-12)


### Bug Fixes

* **production:** dispatch templates by id, refuse ambiguous names ([#1261](https://github.com/Jaal-Yantra-Textiles/v2/issues/1261)) ([#1262](https://github.com/Jaal-Yantra-Textiles/v2/issues/1262)) ([36cd2f9](https://github.com/Jaal-Yantra-Textiles/v2/commit/36cd2f97717a22ac1d232cd0eba2ba652c62c127)), closes [#1248](https://github.com/Jaal-Yantra-Textiles/v2/issues/1248)

# [13.87.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.86.1...v13.87.0) (2026-08-12)


### Features

* **ops:** divergence denominator ([#1259](https://github.com/Jaal-Yantra-Textiles/v2/issues/1259)), and category-aware template recovery for parked runs ([#1260](https://github.com/Jaal-Yantra-Textiles/v2/issues/1260)) ([1825d45](https://github.com/Jaal-Yantra-Textiles/v2/commit/1825d453134c54c208c486bb9eada8cc7ae53480)), closes [#1172](https://github.com/Jaal-Yantra-Textiles/v2/issues/1172)

## [13.86.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.86.0...v13.86.1) (2026-08-12)


### Bug Fixes

* **ops:** read both halves of a stock level, and report when they disagree ([#1258](https://github.com/Jaal-Yantra-Textiles/v2/issues/1258)) ([b8636b8](https://github.com/Jaal-Yantra-Textiles/v2/commit/b8636b834f789bf27eb9b34a8e912faaba688f0d)), closes [#1248](https://github.com/Jaal-Yantra-Textiles/v2/issues/1248)

# [13.86.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.85.0...v13.86.0) (2026-08-11)


### Features

* **ops:** bring negative stock levels back to zero ([#1257](https://github.com/Jaal-Yantra-Textiles/v2/issues/1257)) ([77c7f47](https://github.com/Jaal-Yantra-Textiles/v2/commit/77c7f473631ca3bad3f208cb1b00f7a13b9f05b3)), closes [#1251](https://github.com/Jaal-Yantra-Textiles/v2/issues/1251)
* **assistant:** re-send a partner's parked production runs back to them ([#1256](https://github.com/Jaal-Yantra-Textiles/v2/issues/1256)) ([d04ff10](https://github.com/Jaal-Yantra-Textiles/v2/commit/d04ff105a330ac44e9efe26c2ee2c297d4de6a36))

# [13.85.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.84.0...v13.85.0) (2026-08-11)


### Features

* **consumption:** deduct from where the material is, gated on locations we own ([#1255](https://github.com/Jaal-Yantra-Textiles/v2/issues/1255)) ([8b47491](https://github.com/Jaal-Yantra-Textiles/v2/commit/8b47491e998db933f55c511f7cc6cf0285e16330))

# [13.84.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.83.1...v13.84.0) (2026-08-11)


### Bug Fixes

* **ops:** stop rewind-production-run claiming it re-mirrors the unified order ([#1228](https://github.com/Jaal-Yantra-Textiles/v2/issues/1228)) ([#1252](https://github.com/Jaal-Yantra-Textiles/v2/issues/1252)) ([0128294](https://github.com/Jaal-Yantra-Textiles/v2/commit/0128294e533bb9c0a1bd0ab19cf2a082b57c9bdb))
* **designs:** stop the inventory sanitiser rebuilding every Date as {} ([#1253](https://github.com/Jaal-Yantra-Textiles/v2/issues/1253)) ([49d935e](https://github.com/Jaal-Yantra-Textiles/v2/commit/49d935e7af4c7b295e367c4c65a4e53beb99a11c)), closes [#1248](https://github.com/Jaal-Yantra-Textiles/v2/issues/1248)


### Features

* **consumption:** make the design's Preferred location decide the deduction ([#1254](https://github.com/Jaal-Yantra-Textiles/v2/issues/1254)) ([96325a0](https://github.com/Jaal-Yantra-Textiles/v2/commit/96325a0d49e857e0fce2a36b44d0a349035d8b32))

## [13.83.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.83.0...v13.83.1) (2026-08-11)


### Bug Fixes

* **production-runs:** stop counting stock sales as production, and ask what a consumption quantity measures ([#1248](https://github.com/Jaal-Yantra-Textiles/v2/issues/1248)) ([#1251](https://github.com/Jaal-Yantra-Textiles/v2/issues/1251)) ([f70fe23](https://github.com/Jaal-Yantra-Textiles/v2/commit/f70fe235bfe8cf8b150e9476160c025e580d1277)), closes [#891](https://github.com/Jaal-Yantra-Textiles/v2/issues/891) [#1228](https://github.com/Jaal-Yantra-Textiles/v2/issues/1228) [#1238](https://github.com/Jaal-Yantra-Textiles/v2/issues/1238)

# [13.83.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.82.1...v13.83.0) (2026-08-11)


### Bug Fixes

* **admin-assistant:** stop the transport dropping every message ([#1238](https://github.com/Jaal-Yantra-Textiles/v2/issues/1238)) ([230f541](https://github.com/Jaal-Yantra-Textiles/v2/commit/230f541fa6ea8bf9dc489792c6d37069ec87c5eb)), closes [#1242](https://github.com/Jaal-Yantra-Textiles/v2/issues/1242)


### Features

* **consumption:** apply committed consumption to our own stock ([#1250](https://github.com/Jaal-Yantra-Textiles/v2/issues/1250)) ([6200bcc](https://github.com/Jaal-Yantra-Textiles/v2/commit/6200bcc3fcd0d206ebf351bbccd3803a72e2de8f))

## [13.82.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.82.0...v13.82.1) (2026-08-10)


### Bug Fixes

* **inventory-orders:** repair reversed order routes, and give the assistant the ops surface ([#1249](https://github.com/Jaal-Yantra-Textiles/v2/issues/1249)) ([365c86a](https://github.com/Jaal-Yantra-Textiles/v2/commit/365c86aefca4150c22f491ce55b8a55b3c14a5ca))

# [13.82.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.81.0...v13.82.0) (2026-08-10)


### Features

* **production-runs:** render the run activity timeline, and put goods movement on it ([#1239](https://github.com/Jaal-Yantra-Textiles/v2/issues/1239)) ([#1246](https://github.com/Jaal-Yantra-Textiles/v2/issues/1246)) ([886152e](https://github.com/Jaal-Yantra-Textiles/v2/commit/886152e18501778b16a0ed0b6d2e410949191a3c)), closes [#1093](https://github.com/Jaal-Yantra-Textiles/v2/issues/1093) [#1245](https://github.com/Jaal-Yantra-Textiles/v2/issues/1245)

# [13.81.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.80.0...v13.81.0) (2026-08-10)


### Features

* **admin-assistant:** image attachments, materials from photos, idea-to-design tools ([#1238](https://github.com/Jaal-Yantra-Textiles/v2/issues/1238)) ([#1242](https://github.com/Jaal-Yantra-Textiles/v2/issues/1242)) ([e0819df](https://github.com/Jaal-Yantra-Textiles/v2/commit/e0819dfcf6890be360d8e042c61404840897dbac)), closes [#769](https://github.com/Jaal-Yantra-Textiles/v2/issues/769)

# [13.80.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.79.0...v13.80.0) (2026-08-10)


### Bug Fixes

* **delhivery:** declare the shipment's value and book the pickup from admin ([#1241](https://github.com/Jaal-Yantra-Textiles/v2/issues/1241)) ([0521f63](https://github.com/Jaal-Yantra-Textiles/v2/commit/0521f6345802cc1a51a5b4f77ffb7e629d281a9f)), closes [#83](https://github.com/Jaal-Yantra-Textiles/v2/issues/83) [#1234](https://github.com/Jaal-Yantra-Textiles/v2/issues/1234) [#83](https://github.com/Jaal-Yantra-Textiles/v2/issues/83)


### Features

* **admin-assistant:** context compaction, message queueing, scroll control ([#1238](https://github.com/Jaal-Yantra-Textiles/v2/issues/1238)) ([#1240](https://github.com/Jaal-Yantra-Textiles/v2/issues/1240)) ([9888278](https://github.com/Jaal-Yantra-Textiles/v2/commit/9888278e13fbf70e817e63fc4374b457fcf00afe))

# [13.79.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.78.1...v13.79.0) (2026-08-09)


### Features

* **production-runs:** let admins correct a partner's reported output ([#1239](https://github.com/Jaal-Yantra-Textiles/v2/issues/1239)) ([e3a9e64](https://github.com/Jaal-Yantra-Textiles/v2/commit/e3a9e64f338610de424598c7baa823183c42c9ab)), closes [#1238](https://github.com/Jaal-Yantra-Textiles/v2/issues/1238)

## [13.78.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.78.0...v13.78.1) (2026-08-09)


### Bug Fixes

* **shipping:** Delhivery fulfillments silently recorded with no waybill ([#1234](https://github.com/Jaal-Yantra-Textiles/v2/issues/1234)) ([#1235](https://github.com/Jaal-Yantra-Textiles/v2/issues/1235)) ([4928e32](https://github.com/Jaal-Yantra-Textiles/v2/commit/4928e325c9876cfb5ce1f055c7acee183ba3406e)), closes [#891](https://github.com/Jaal-Yantra-Textiles/v2/issues/891)

# [13.78.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.77.1...v13.78.0) (2026-08-09)


### Features

* **production-runs:** goods transfers between partners, with carrier shipment ([#891](https://github.com/Jaal-Yantra-Textiles/v2/issues/891)) ([#1233](https://github.com/Jaal-Yantra-Textiles/v2/issues/1233)) ([b7df728](https://github.com/Jaal-Yantra-Textiles/v2/commit/b7df72891c17170af81d7e9bb797bfca9def80f0)), closes [#1225](https://github.com/Jaal-Yantra-Textiles/v2/issues/1225)

## [13.77.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.77.0...v13.77.1) (2026-08-09)


### Bug Fixes

* **partner:** add the missing MikroORM migration snapshot ([#1230](https://github.com/Jaal-Yantra-Textiles/v2/issues/1230)) ([5cadb75](https://github.com/Jaal-Yantra-Textiles/v2/commit/5cadb7583dd6bda5dd89bc2196b9533e48bc469e)), closes [#1228](https://github.com/Jaal-Yantra-Textiles/v2/issues/1228)

# [13.77.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.76.2...v13.77.0) (2026-08-09)


### Features

* **production-runs:** let admins re-assign a parked run to the same or a new partner ([#1228](https://github.com/Jaal-Yantra-Textiles/v2/issues/1228)) ([#1229](https://github.com/Jaal-Yantra-Textiles/v2/issues/1229)) ([bfae110](https://github.com/Jaal-Yantra-Textiles/v2/commit/bfae1102f842160f5658e47a324a0607d253d2f1)), closes [#1093](https://github.com/Jaal-Yantra-Textiles/v2/issues/1093)

## [13.76.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.76.1...v13.76.2) (2026-08-08)


### Bug Fixes

* **shipping:** recreate the carrier order when Shiprocket returns a CANCELED one ([#1227](https://github.com/Jaal-Yantra-Textiles/v2/issues/1227)) ([bd853ae](https://github.com/Jaal-Yantra-Textiles/v2/commit/bd853aefa0a188399de87db967857f920c6bd201)), closes [#1224](https://github.com/Jaal-Yantra-Textiles/v2/issues/1224)
* **shipping:** try the next intl courier, opt out of insurance, name credits to partners ([#1226](https://github.com/Jaal-Yantra-Textiles/v2/issues/1226)) ([#1226](https://github.com/Jaal-Yantra-Textiles/v2/issues/1226)) ([5475c2f](https://github.com/Jaal-Yantra-Textiles/v2/commit/5475c2f311decd65cfb85462b92623658bd1f6e2)), closes [#1224](https://github.com/Jaal-Yantra-Textiles/v2/issues/1224)

## [13.76.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.76.0...v13.76.1) (2026-08-08)


### Bug Fixes

* **customs:** reject a short HSN before the carrier does (intl needs 8 digits) ([#1222](https://github.com/Jaal-Yantra-Textiles/v2/issues/1222)) ([d440800](https://github.com/Jaal-Yantra-Textiles/v2/commit/d440800d3f296638ed8c5f97268de020593a1bb1))
* **shipping:** send isd_code for every intl destination, never silently omit ([#1224](https://github.com/Jaal-Yantra-Textiles/v2/issues/1224)) ([4643030](https://github.com/Jaal-Yantra-Textiles/v2/commit/46430305ef2d6f435751da342044ec4043c0b4e8)), closes [#1215](https://github.com/Jaal-Yantra-Textiles/v2/issues/1215)

# [13.76.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.75.0...v13.76.0) (2026-08-07)


### Bug Fixes

* **partners:** add the missing auth matcher for the fulfillment-label alias ([#1204](https://github.com/Jaal-Yantra-Textiles/v2/issues/1204)) ([#1221](https://github.com/Jaal-Yantra-Textiles/v2/issues/1221)) ([957e760](https://github.com/Jaal-Yantra-Textiles/v2/commit/957e760ebca8ed5eb496a815b9ac95093a112919))
* **shipping:** forward parcel dimensions to international rate quotes ([#1220](https://github.com/Jaal-Yantra-Textiles/v2/issues/1220)) ([64fa82a](https://github.com/Jaal-Yantra-Textiles/v2/commit/64fa82a448150c8c1423f68f457b45e3ce7e3860)), closes [pre-#1215](https://github.com/pre-/issues/1215) [#1215](https://github.com/Jaal-Yantra-Textiles/v2/issues/1215) [#1213](https://github.com/Jaal-Yantra-Textiles/v2/issues/1213) [#1215](https://github.com/Jaal-Yantra-Textiles/v2/issues/1215) [pre-#1215](https://github.com/pre-/issues/1215) [#1215](https://github.com/Jaal-Yantra-Textiles/v2/issues/1215) [#1215](https://github.com/Jaal-Yantra-Textiles/v2/issues/1215)
* **shipping:** international Shiprocket delivery block, rates and declared value ([#1215](https://github.com/Jaal-Yantra-Textiles/v2/issues/1215)) ([a5b9503](https://github.com/Jaal-Yantra-Textiles/v2/commit/a5b950346e3e52527af49da7c360cb10a7ad60ae))
* **customs:** stop a stale env var overriding an expired LUT ([#1219](https://github.com/Jaal-Yantra-Textiles/v2/issues/1219)) ([491d571](https://github.com/Jaal-Yantra-Textiles/v2/commit/491d571f10d1ee274d73b69b5be6bf83ff027d50))


### Features

* **customs:** export-LUT admin settings page + expiry warning job ([#1216](https://github.com/Jaal-Yantra-Textiles/v2/issues/1216)) ([#1218](https://github.com/Jaal-Yantra-Textiles/v2/issues/1218)) ([1f3b549](https://github.com/Jaal-Yantra-Textiles/v2/commit/1f3b5494de2fa3153d593e68f91ad6530e2a048d)), closes [#1217](https://github.com/Jaal-Yantra-Textiles/v2/issues/1217)
* **customs:** resolve export IGST status from a recorded LUT ([#1216](https://github.com/Jaal-Yantra-Textiles/v2/issues/1216)) ([#1217](https://github.com/Jaal-Yantra-Textiles/v2/issues/1217)) ([164e4c7](https://github.com/Jaal-Yantra-Textiles/v2/commit/164e4c7fdd2b4087f06e8a89f014af1028dc3c1e)), closes [#1208](https://github.com/Jaal-Yantra-Textiles/v2/issues/1208)

# [13.75.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.74.4...v13.75.0) (2026-08-06)


### Bug Fixes

* **shipping:** fall back Shiprocket phone/pincode to billing + customer ([#1212](https://github.com/Jaal-Yantra-Textiles/v2/issues/1212)) ([688bb0d](https://github.com/Jaal-Yantra-Textiles/v2/commit/688bb0d88f5166300de139b2df48a018417e8b80)), closes [#1211](https://github.com/Jaal-Yantra-Textiles/v2/issues/1211)


### Features

* **shipping:** courier selection in partner Mark-as-Shipped ([#1214](https://github.com/Jaal-Yantra-Textiles/v2/issues/1214)) ([500a6be](https://github.com/Jaal-Yantra-Textiles/v2/commit/500a6be2390c2decc7dbc1839c857ebfdc97c1a0)), closes [#641](https://github.com/Jaal-Yantra-Textiles/v2/issues/641)
* **shipping:** parcel weight + dimensions in partner Mark-as-Shipped ([#1213](https://github.com/Jaal-Yantra-Textiles/v2/issues/1213)) ([fc30178](https://github.com/Jaal-Yantra-Textiles/v2/commit/fc3017889be5a73c5ce22d4e7861d4125dab96b5))

## [13.74.4](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.74.3...v13.74.4) (2026-08-06)


### Bug Fixes

* **shipping:** normalize HSN to digits and fall back billing_state for Shiprocket ([#1211](https://github.com/Jaal-Yantra-Textiles/v2/issues/1211)) ([6ff5a41](https://github.com/Jaal-Yantra-Textiles/v2/commit/6ff5a418ff0f2d430646ad8cb149ce6b5b9b23f7))

## [13.74.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.74.2...v13.74.3) (2026-08-06)


### Bug Fixes

* **shipping:** refuse Delhivery for international destinations, and send its HSN ([#1210](https://github.com/Jaal-Yantra-Textiles/v2/issues/1210)) ([27622d3](https://github.com/Jaal-Yantra-Textiles/v2/commit/27622d30f06981008da8a72b061995521c3059ed)), closes [#348](https://github.com/Jaal-Yantra-Textiles/v2/issues/348) [#1206](https://github.com/Jaal-Yantra-Textiles/v2/issues/1206)

## [13.74.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.74.1...v13.74.2) (2026-08-06)


### Bug Fixes

* **customs:** scope HS-code routes through the sales-channel pivot, not a product filter ([#1209](https://github.com/Jaal-Yantra-Textiles/v2/issues/1209)) ([1419338](https://github.com/Jaal-Yantra-Textiles/v2/commit/14193385f1a0885ab2e9ff2628c8849ae0332d78))

## [13.74.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.74.0...v13.74.1) (2026-08-05)


### Bug Fixes

* **migrations:** make the ad-planning FK idempotent so migrate can complete ([#1207](https://github.com/Jaal-Yantra-Textiles/v2/issues/1207)) ([8870eca](https://github.com/Jaal-Yantra-Textiles/v2/commit/8870ecad3759da260e532016cd57facb32de66e6)), closes [#1206](https://github.com/Jaal-Yantra-Textiles/v2/issues/1206)

# [13.74.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.73.10...v13.74.0) (2026-08-05)


### Features

* **shipping:** international HSN sourcing, bulk HS-code tooling, two-step partner ship flow, and net-payout transparency ([#1206](https://github.com/Jaal-Yantra-Textiles/v2/issues/1206)) ([82e6be1](https://github.com/Jaal-Yantra-Textiles/v2/commit/82e6be164a13051e5d40b5d35c358b4638e8da13))

## [13.73.10](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.73.9...v13.73.10) (2026-08-05)


### Bug Fixes

* **api:** map MedusaError types to real HTTP statuses instead of collapsing to 400 [[#1202](https://github.com/Jaal-Yantra-Textiles/v2/issues/1202)] ([#1205](https://github.com/Jaal-Yantra-Textiles/v2/issues/1205)) ([6726ef4](https://github.com/Jaal-Yantra-Textiles/v2/commit/6726ef4173f1ed6f951885c9911e0ec8578c953c)), closes [fall-throu#to-500](https://github.com/fall-throu/issues/to-500) [#1204](https://github.com/Jaal-Yantra-Textiles/v2/issues/1204)

## [13.73.9](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.73.8...v13.73.9) (2026-08-05)


### Bug Fixes

* **partner-ui:** a storeless partner's order detail blanked on any fulfillment with a location_id ([#1203](https://github.com/Jaal-Yantra-Textiles/v2/issues/1203)) ([3b20d28](https://github.com/Jaal-Yantra-Textiles/v2/commit/3b20d28430387e985e87070ea0968d7c54f67e2a)), closes [#1158](https://github.com/Jaal-Yantra-Textiles/v2/issues/1158) [#1202](https://github.com/Jaal-Yantra-Textiles/v2/issues/1202)

## [13.73.8](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.73.7...v13.73.8) (2026-08-05)


### Bug Fixes

* **tests:** the store-currency backfill spec raced the region.created subscriber [[#1187](https://github.com/Jaal-Yantra-Textiles/v2/issues/1187)] ([#1200](https://github.com/Jaal-Yantra-Textiles/v2/issues/1200)) ([b1fab0c](https://github.com/Jaal-Yantra-Textiles/v2/commit/b1fab0ceab5c8790ab46592d7c63f3255ba62e9d))

## [13.73.7](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.73.6...v13.73.7) (2026-08-05)


### Bug Fixes

* **#1174:** build the runtime dep tree from the lockfile, not the registry ([#1198](https://github.com/Jaal-Yantra-Textiles/v2/issues/1198)) ([fd7636a](https://github.com/Jaal-Yantra-Textiles/v2/commit/fd7636adbc1d6f03bce8013c129803902d86feca)), closes [#1174](https://github.com/Jaal-Yantra-Textiles/v2/issues/1174) [#1174](https://github.com/Jaal-Yantra-Textiles/v2/issues/1174) [#1173](https://github.com/Jaal-Yantra-Textiles/v2/issues/1173) [#1174](https://github.com/Jaal-Yantra-Textiles/v2/issues/1174) [#1174](https://github.com/Jaal-Yantra-Textiles/v2/issues/1174) [#1196](https://github.com/Jaal-Yantra-Textiles/v2/issues/1196) [#1174](https://github.com/Jaal-Yantra-Textiles/v2/issues/1174)

## [13.73.6](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.73.5...v13.73.6) (2026-08-04)


### Bug Fixes

* **#1195:** restore "Mark as shipped" — requires_shipping, not the pickup rule ([#1196](https://github.com/Jaal-Yantra-Textiles/v2/issues/1196)) ([50a0eba](https://github.com/Jaal-Yantra-Textiles/v2/commit/50a0eba9dc181ec0729fef2a20ad252bb9016d46)), closes [#1195](https://github.com/Jaal-Yantra-Textiles/v2/issues/1195) [#1195](https://github.com/Jaal-Yantra-Textiles/v2/issues/1195) [#1195](https://github.com/Jaal-Yantra-Textiles/v2/issues/1195) [#1195](https://github.com/Jaal-Yantra-Textiles/v2/issues/1195) [#1195](https://github.com/Jaal-Yantra-Textiles/v2/issues/1195) [#1195](https://github.com/Jaal-Yantra-Textiles/v2/issues/1195)

## [13.73.5](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.73.4...v13.73.5) (2026-07-31)


### Bug Fixes

* **tests:** the tax-band spec asserted which actor won a race with a subscriber [[#1187](https://github.com/Jaal-Yantra-Textiles/v2/issues/1187)] ([#1194](https://github.com/Jaal-Yantra-Textiles/v2/issues/1194)) ([df3a82c](https://github.com/Jaal-Yantra-Textiles/v2/commit/df3a82c3d11416a2b47db7ba5baa860c718439bd))

## [13.73.4](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.73.3...v13.73.4) (2026-07-31)


### Bug Fixes

* **tests:** raise the spec timeout floor — 31 specs opted below it and failed only on CI [[#1187](https://github.com/Jaal-Yantra-Textiles/v2/issues/1187)] ([#1193](https://github.com/Jaal-Yantra-Textiles/v2/issues/1193)) ([c5079e8](https://github.com/Jaal-Yantra-Textiles/v2/commit/c5079e87fdfcf0ee816bca1528a222d7599a0943)), closes [#1192](https://github.com/Jaal-Yantra-Textiles/v2/issues/1192) [#1192](https://github.com/Jaal-Yantra-Textiles/v2/issues/1192)

## [13.73.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.73.2...v13.73.3) (2026-07-30)


### Bug Fixes

* **#1187:** clear the remaining 57 suite failures — six of them production bugs ([#1192](https://github.com/Jaal-Yantra-Textiles/v2/issues/1192)) ([375e8a3](https://github.com/Jaal-Yantra-Textiles/v2/commit/375e8a362657d5f7a7bfa3cc7c989421915f76ce)), closes [#1187](https://github.com/Jaal-Yantra-Textiles/v2/issues/1187) [#1187](https://github.com/Jaal-Yantra-Textiles/v2/issues/1187) [#1187](https://github.com/Jaal-Yantra-Textiles/v2/issues/1187) [#1187](https://github.com/Jaal-Yantra-Textiles/v2/issues/1187) [#1187](https://github.com/Jaal-Yantra-Textiles/v2/issues/1187) [#271](https://github.com/Jaal-Yantra-Textiles/v2/issues/271) [#1187](https://github.com/Jaal-Yantra-Textiles/v2/issues/1187) [#1187](https://github.com/Jaal-Yantra-Textiles/v2/issues/1187) [#707](https://github.com/Jaal-Yantra-Textiles/v2/issues/707) [#1187](https://github.com/Jaal-Yantra-Textiles/v2/issues/1187) [#1187](https://github.com/Jaal-Yantra-Textiles/v2/issues/1187) [#1187](https://github.com/Jaal-Yantra-Textiles/v2/issues/1187) [#1187](https://github.com/Jaal-Yantra-Textiles/v2/issues/1187) [#1187](https://github.com/Jaal-Yantra-Textiles/v2/issues/1187) [#1189](https://github.com/Jaal-Yantra-Textiles/v2/issues/1189) [#1190](https://github.com/Jaal-Yantra-Textiles/v2/issues/1190)

## [13.73.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.73.1...v13.73.2) (2026-07-30)


### Bug Fixes

* **tests,ad-planning,feedback:** clear 192 of the 200 failures the new CI gate exposed [[#1187](https://github.com/Jaal-Yantra-Textiles/v2/issues/1187)] ([#1191](https://github.com/Jaal-Yantra-Textiles/v2/issues/1191)) ([e81c7af](https://github.com/Jaal-Yantra-Textiles/v2/commit/e81c7af72ab33f7fd5c758f07c3f7a5d9116b4f1)), closes [#1179](https://github.com/Jaal-Yantra-Textiles/v2/issues/1179)

## [13.73.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.73.0...v13.73.1) (2026-07-30)


### Bug Fixes

* **ci:** make the integration suite gate real — run the tests, fit the job limit [[#1187](https://github.com/Jaal-Yantra-Textiles/v2/issues/1187)][[#1188](https://github.com/Jaal-Yantra-Textiles/v2/issues/1188)] ([#1190](https://github.com/Jaal-Yantra-Textiles/v2/issues/1190)) ([db32f68](https://github.com/Jaal-Yantra-Textiles/v2/commit/db32f680f67acf84d60e3121a8743a4d9a6c1c00))

# [13.73.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.72.0...v13.73.0) (2026-07-29)


### Bug Fixes

* **partners,tests:** repair 6 dormant-spec failures on main [[#1184](https://github.com/Jaal-Yantra-Textiles/v2/issues/1184)] ([#1186](https://github.com/Jaal-Yantra-Textiles/v2/issues/1186)) ([003e030](https://github.com/Jaal-Yantra-Textiles/v2/commit/003e030c74abe94a32e11f2c982bff3376785914)), closes [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778) [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778)


### Features

* **admin,partners:** inspection mirror for website + storefront [[#843](https://github.com/Jaal-Yantra-Textiles/v2/issues/843)] ([#1185](https://github.com/Jaal-Yantra-Textiles/v2/issues/1185)) ([8b0e30c](https://github.com/Jaal-Yantra-Textiles/v2/commit/8b0e30c5b55e9e57003cac0be14f80f07f0b1c76)), closes [#1184](https://github.com/Jaal-Yantra-Textiles/v2/issues/1184)

# [13.72.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.71.0...v13.72.0) (2026-07-28)


### Features

* **admin,partners:** inspection mirror for designs + production runs [[#843](https://github.com/Jaal-Yantra-Textiles/v2/issues/843)] ([#1182](https://github.com/Jaal-Yantra-Textiles/v2/issues/1182)) ([e4d82f8](https://github.com/Jaal-Yantra-Textiles/v2/commit/e4d82f820b8fca1f43b78bc967364432bace8623)), closes [#1175](https://github.com/Jaal-Yantra-Textiles/v2/issues/1175) [#920](https://github.com/Jaal-Yantra-Textiles/v2/issues/920) [#1180](https://github.com/Jaal-Yantra-Textiles/v2/issues/1180)
* **admin,partners:** inspection mirror for products + inventory [[#843](https://github.com/Jaal-Yantra-Textiles/v2/issues/843)] ([#1183](https://github.com/Jaal-Yantra-Textiles/v2/issues/1183)) ([0b2498a](https://github.com/Jaal-Yantra-Textiles/v2/commit/0b2498a8d006d2993beaf8046db6b1567a849c6e)), closes [#1158](https://github.com/Jaal-Yantra-Textiles/v2/issues/1158)

# [13.71.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.70.0...v13.71.0) (2026-07-27)


### Bug Fixes

* **stores,test:** default shipping profile when none exists; stop fixtures picking Stripe [[#1176](https://github.com/Jaal-Yantra-Textiles/v2/issues/1176)] ([#1177](https://github.com/Jaal-Yantra-Textiles/v2/issues/1177)) ([36a6b45](https://github.com/Jaal-Yantra-Textiles/v2/commit/36a6b458c6e08fc174947258dbf9c9e9867d83ed)), closes [#394](https://github.com/Jaal-Yantra-Textiles/v2/issues/394)
* **admin:** production-run ?q= search + name-only design create, and the CI 429 [[#1172](https://github.com/Jaal-Yantra-Textiles/v2/issues/1172)] ([#1173](https://github.com/Jaal-Yantra-Textiles/v2/issues/1173)) ([30eaeb5](https://github.com/Jaal-Yantra-Textiles/v2/commit/30eaeb5ca9a0772f4b45ca83e3ebfcd3fe2ba8e6)), closes [#1170](https://github.com/Jaal-Yantra-Textiles/v2/issues/1170)


### Features

* **admin:** partner inspection mirror — read-proxy orders + onboarding profile [[#843](https://github.com/Jaal-Yantra-Textiles/v2/issues/843)] ([#1175](https://github.com/Jaal-Yantra-Textiles/v2/issues/1175)) ([43571bf](https://github.com/Jaal-Yantra-Textiles/v2/commit/43571bfface76179f3cced09f5d5a35a0e19290d)), closes [#2](https://github.com/Jaal-Yantra-Textiles/v2/issues/2) [#648](https://github.com/Jaal-Yantra-Textiles/v2/issues/648) [#1](https://github.com/Jaal-Yantra-Textiles/v2/issues/1)

# [13.70.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.69.0...v13.70.0) (2026-07-26)


### Features

* **admin-mcp:** orders, production-run and design ops tools [[#1165](https://github.com/Jaal-Yantra-Textiles/v2/issues/1165)][[#1166](https://github.com/Jaal-Yantra-Textiles/v2/issues/1166)][[#1167](https://github.com/Jaal-Yantra-Textiles/v2/issues/1167)] ([#1170](https://github.com/Jaal-Yantra-Textiles/v2/issues/1170)) ([8e2c85b](https://github.com/Jaal-Yantra-Textiles/v2/commit/8e2c85bd655b8dca1369b6761629d5499b3e70ab)), closes [#843](https://github.com/Jaal-Yantra-Textiles/v2/issues/843) [#1169](https://github.com/Jaal-Yantra-Textiles/v2/issues/1169) [#1168](https://github.com/Jaal-Yantra-Textiles/v2/issues/1168)


### Performance Improvements

* **admin-mcp:** slice the tool registry per ask instead of binding all of it [[#1168](https://github.com/Jaal-Yantra-Textiles/v2/issues/1168)] ([#1171](https://github.com/Jaal-Yantra-Textiles/v2/issues/1171)) ([78eebfd](https://github.com/Jaal-Yantra-Textiles/v2/commit/78eebfd70276913b9d09b1512d0ffd0a4a3e4329))

# [13.69.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.68.1...v13.69.0) (2026-07-26)


### Features

* **admin-mcp:** partner ops read+write tools via chat [[#843](https://github.com/Jaal-Yantra-Textiles/v2/issues/843)] ([#1164](https://github.com/Jaal-Yantra-Textiles/v2/issues/1164)) ([65f897e](https://github.com/Jaal-Yantra-Textiles/v2/commit/65f897e11f02ce6bc677d45c9ddaf61e5e8584a4))
* **admin-mcp:** partner ops round 2 — CRUD, admins, whatsapp, artisan [[#843](https://github.com/Jaal-Yantra-Textiles/v2/issues/843)] ([#1169](https://github.com/Jaal-Yantra-Textiles/v2/issues/1169)) ([9801598](https://github.com/Jaal-Yantra-Textiles/v2/commit/98015987388303de65fc33c5dfbc95523f612861)), closes [#1164](https://github.com/Jaal-Yantra-Textiles/v2/issues/1164) [#1165](https://github.com/Jaal-Yantra-Textiles/v2/issues/1165) [#1166](https://github.com/Jaal-Yantra-Textiles/v2/issues/1166) [#1167](https://github.com/Jaal-Yantra-Textiles/v2/issues/1167) [#1168](https://github.com/Jaal-Yantra-Textiles/v2/issues/1168)

## [13.68.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.68.0...v13.68.1) (2026-07-25)


### Bug Fixes

* **partner-tasks:** cost capture, subtask cascade, admin cost edit [[#1162](https://github.com/Jaal-Yantra-Textiles/v2/issues/1162)] ([#1163](https://github.com/Jaal-Yantra-Textiles/v2/issues/1163)) ([216e6ac](https://github.com/Jaal-Yantra-Textiles/v2/commit/216e6ac36bd2bbc9cc04ae3d9953af698d1bdd74))
* **partner-designs:** gate owner-only surfaces on real ownership, not owner_partner_id truthiness [[#920](https://github.com/Jaal-Yantra-Textiles/v2/issues/920)] ([#1159](https://github.com/Jaal-Yantra-Textiles/v2/issues/1159)) ([aa6ee54](https://github.com/Jaal-Yantra-Textiles/v2/commit/aa6ee542d7a75b042fa723d8740a5d2cd4cfd242))
* **handloom-import:** HTTP Basic auth for Medusa sk_ keys + richer person import [[#1030](https://github.com/Jaal-Yantra-Textiles/v2/issues/1030)] ([#1160](https://github.com/Jaal-Yantra-Textiles/v2/issues/1160)) ([aa8d4e2](https://github.com/Jaal-Yantra-Textiles/v2/commit/aa8d4e2f4e8ae30f69c9d02d2b769b07fe469aa6)), closes [#1031](https://github.com/Jaal-Yantra-Textiles/v2/issues/1031)
* **partner-orders:** storeless partner can load work-order detail (no store required) ([#1158](https://github.com/Jaal-Yantra-Textiles/v2/issues/1158)) ([a5fc29b](https://github.com/Jaal-Yantra-Textiles/v2/commit/a5fc29be543c9037d091db14bfb2c511b7f0d16f))

# [13.68.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.67.0...v13.68.0) (2026-07-24)


### Bug Fixes

* **whatsapp:** valid reminder header example URL + wire SSM override [[#1093](https://github.com/Jaal-Yantra-Textiles/v2/issues/1093)] ([#1155](https://github.com/Jaal-Yantra-Textiles/v2/issues/1155)) ([13fdaff](https://github.com/Jaal-Yantra-Textiles/v2/commit/13fdaff8e96aa2e3ff66338a2205b379c33ae1a4))


### Features

* **production-runs:** actionable WhatsApp reminders + cap-2 reassignment [[#1093](https://github.com/Jaal-Yantra-Textiles/v2/issues/1093)] ([#1153](https://github.com/Jaal-Yantra-Textiles/v2/issues/1153)) ([e192aef](https://github.com/Jaal-Yantra-Textiles/v2/commit/e192aef2e2b4a4a4c626137be76093887476254a))
* **email-templates:** add investor-quarterly-report template ([#997](https://github.com/Jaal-Yantra-Textiles/v2/issues/997)) ([3990631](https://github.com/Jaal-Yantra-Textiles/v2/commit/39906314cb285aa0938a42856fe10c499ced6f3b))
* **store-chat:** capture shopper name+email as a lead via capture_contact tool ([#1156](https://github.com/Jaal-Yantra-Textiles/v2/issues/1156)) ([22ad352](https://github.com/Jaal-Yantra-Textiles/v2/commit/22ad352b0c58068de347dbdc0dd688313845cdca)), closes [#835](https://github.com/Jaal-Yantra-Textiles/v2/issues/835) [#881](https://github.com/Jaal-Yantra-Textiles/v2/issues/881)
* **ops:** Data-Plumbing job to install/replace partner-run WhatsApp flow [[#1093](https://github.com/Jaal-Yantra-Textiles/v2/issues/1093)] ([#1154](https://github.com/Jaal-Yantra-Textiles/v2/issues/1154)) ([dc14cf5](https://github.com/Jaal-Yantra-Textiles/v2/commit/dc14cf56d5a68a07ada5571bdabe8777cf40d16a))
* **shipping:** friendly intl-prerequisites gate before label generation [[#1118](https://github.com/Jaal-Yantra-Textiles/v2/issues/1118)] ([#1157](https://github.com/Jaal-Yantra-Textiles/v2/issues/1157)) ([00a840f](https://github.com/Jaal-Yantra-Textiles/v2/commit/00a840fd094bfc7d281030c07b9a6ca4f773f182)), closes [#1119](https://github.com/Jaal-Yantra-Textiles/v2/issues/1119)

# [13.67.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.66.0...v13.67.0) (2026-07-23)


### Bug Fixes

* **emailkit:** guard Kit-lane summary transform on send initiate [[#1059](https://github.com/Jaal-Yantra-Textiles/v2/issues/1059)] ([#1152](https://github.com/Jaal-Yantra-Textiles/v2/issues/1152)) ([32af750](https://github.com/Jaal-Yantra-Textiles/v2/commit/32af750b4937e5129a5ab32c39f2167fef38eb15))
* **designs:** route designer-invite email through Maileroo (email_partner) [[#1113](https://github.com/Jaal-Yantra-Textiles/v2/issues/1113)] ([bb1c1a3](https://github.com/Jaal-Yantra-Textiles/v2/commit/bb1c1a31fb20ef61dec3ad1f6817df087485132d))


### Features

* **designs:** admin moodboard parity — insert-block palette + construction picker [[#1113](https://github.com/Jaal-Yantra-Textiles/v2/issues/1113)] ([#1135](https://github.com/Jaal-Yantra-Textiles/v2/issues/1135)) ([36e2996](https://github.com/Jaal-Yantra-Textiles/v2/commit/36e2996cfc5fce13d86c96129fef7caddd133a42)), closes [#1134](https://github.com/Jaal-Yantra-Textiles/v2/issues/1134) [#1134](https://github.com/Jaal-Yantra-Textiles/v2/issues/1134)
* **production-runs:** aggregate qty, cancel reversal, race guard [[#1123](https://github.com/Jaal-Yantra-Textiles/v2/issues/1123)] ([#1147](https://github.com/Jaal-Yantra-Textiles/v2/issues/1147)) ([6281f54](https://github.com/Jaal-Yantra-Textiles/v2/commit/6281f54997fff52880d9a048be05ce2a1031ec8b)), closes [#1112](https://github.com/Jaal-Yantra-Textiles/v2/issues/1112)
* **designs:** brief-as-cards moodboard + partner generate route [[#1113](https://github.com/Jaal-Yantra-Textiles/v2/issues/1113)] ([#1131](https://github.com/Jaal-Yantra-Textiles/v2/issues/1131)) ([f70860c](https://github.com/Jaal-Yantra-Textiles/v2/commit/f70860c334da7dc9b237bde421927003a6623b60)), closes [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892)
* **designs:** designer-invite UI — landing, editable moodboard, admin invite panel + email [[#1113](https://github.com/Jaal-Yantra-Textiles/v2/issues/1113)] ([#1133](https://github.com/Jaal-Yantra-Textiles/v2/issues/1133)) ([2b11bcf](https://github.com/Jaal-Yantra-Textiles/v2/commit/2b11bcffd0347455c27bb2097dd5a5cbf79e082a))
* **designs:** editable Concept & Identity, in-canvas toolbar + layers panel [[#1113](https://github.com/Jaal-Yantra-Textiles/v2/issues/1113)] ([#1136](https://github.com/Jaal-Yantra-Textiles/v2/issues/1136)) ([0f9eb54](https://github.com/Jaal-Yantra-Textiles/v2/commit/0f9eb546cfc95cfd07db378c060ddf3dc46debf2))
* **emailkit:** mass blog broadcasts via Kit (kit.com) [[#1059](https://github.com/Jaal-Yantra-Textiles/v2/issues/1059)] ([#1150](https://github.com/Jaal-Yantra-Textiles/v2/issues/1150)) ([39598fe](https://github.com/Jaal-Yantra-Textiles/v2/commit/39598fe7c14c3cce5e1eccbf4181d9c1a124ae0b)), closes [#1024](https://github.com/Jaal-Yantra-Textiles/v2/issues/1024)
* **designs:** moodboard insert-block palette + categorized construction picker [[#1113](https://github.com/Jaal-Yantra-Textiles/v2/issues/1113)] ([#1134](https://github.com/Jaal-Yantra-Textiles/v2/issues/1134)) ([d2816dc](https://github.com/Jaal-Yantra-Textiles/v2/commit/d2816dc2b8d04e3b9864008a9179eff0971fbf0f))
* **designs:** moodboard opens as an editable snapshot + design-workspace template [[#1113](https://github.com/Jaal-Yantra-Textiles/v2/issues/1113)] ([a551e09](https://github.com/Jaal-Yantra-Textiles/v2/commit/a551e09042f21a9675692c8638301f812c82863a)), closes [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892)
* **production-runs:** partner-UI provenance mirror + admin widget polish [[#1124](https://github.com/Jaal-Yantra-Textiles/v2/issues/1124)] ([#1148](https://github.com/Jaal-Yantra-Textiles/v2/issues/1148)) ([050ea0d](https://github.com/Jaal-Yantra-Textiles/v2/commit/050ea0d73b35bf6382c9eeacd2eb8a51c589da2b)), closes [#1112](https://github.com/Jaal-Yantra-Textiles/v2/issues/1112)
* **website:** per-storefront Google Search Console verification token [[#349](https://github.com/Jaal-Yantra-Textiles/v2/issues/349)] ([#1139](https://github.com/Jaal-Yantra-Textiles/v2/issues/1139)) ([becc427](https://github.com/Jaal-Yantra-Textiles/v2/commit/becc427e2e69a047772aa38e289215474f897bba))
* **designs:** scoped designer-invite → stranger accept → granted designer partner [[#1113](https://github.com/Jaal-Yantra-Textiles/v2/issues/1113)] ([#1129](https://github.com/Jaal-Yantra-Textiles/v2/issues/1129)) ([d150f64](https://github.com/Jaal-Yantra-Textiles/v2/commit/d150f64400e6719afc4ded19f27d48e2e7d00715))
* **partner:** self-serve Google Search Console verification token [[#349](https://github.com/Jaal-Yantra-Textiles/v2/issues/349)] ([#1143](https://github.com/Jaal-Yantra-Textiles/v2/issues/1143)) ([0b3929d](https://github.com/Jaal-Yantra-Textiles/v2/commit/0b3929d47650887a5c325b0d5d1cebef4bbf938a)), closes [#1139](https://github.com/Jaal-Yantra-Textiles/v2/issues/1139)
* **partner:** stamp owning partner on retail provenance runs [[#1121](https://github.com/Jaal-Yantra-Textiles/v2/issues/1121)] ([#1145](https://github.com/Jaal-Yantra-Textiles/v2/issues/1145)) ([b8005cb](https://github.com/Jaal-Yantra-Textiles/v2/commit/b8005cb85c4b9325a9a394cf5eaa3f44be798315)), closes [#1112](https://github.com/Jaal-Yantra-Textiles/v2/issues/1112) [#1111](https://github.com/Jaal-Yantra-Textiles/v2/issues/1111)
* **partner:** wire real global search fan-out [[#806](https://github.com/Jaal-Yantra-Textiles/v2/issues/806)] ([#1144](https://github.com/Jaal-Yantra-Textiles/v2/issues/1144)) ([2a25b68](https://github.com/Jaal-Yantra-Textiles/v2/commit/2a25b680fd01835d5b52e80a970dfbb426e38b08))

# [13.66.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.65.0...v13.66.0) (2026-07-21)


### Bug Fixes

* **production-runs:** actually render the product-only runs section [[#1112](https://github.com/Jaal-Yantra-Textiles/v2/issues/1112)] ([#1125](https://github.com/Jaal-Yantra-Textiles/v2/issues/1125)) ([4767bf1](https://github.com/Jaal-Yantra-Textiles/v2/commit/4767bf1cd892b16062a92a01b4f5925dd7b7bef9))
* **admin:** correct guarded-tool confirm args + polish approval card & chat UX [[#1092](https://github.com/Jaal-Yantra-Textiles/v2/issues/1092)] ([#1108](https://github.com/Jaal-Yantra-Textiles/v2/issues/1108)) ([b2948b7](https://github.com/Jaal-Yantra-Textiles/v2/commit/b2948b7947e972fbf928832a0e9ed7edd9750e6c))
* **production-runs:** design-backed retail runs complete on fulfillment, not stuck pending_review [[#1126](https://github.com/Jaal-Yantra-Textiles/v2/issues/1126)] ([#1127](https://github.com/Jaal-Yantra-Textiles/v2/issues/1127)) ([15a028d](https://github.com/Jaal-Yantra-Textiles/v2/commit/15a028d63f50e004a74f5a2bcd8d961ae3a42c72)), closes [#1112](https://github.com/Jaal-Yantra-Textiles/v2/issues/1112) [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342) [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342)
* **census:** redact raw survey PII from public read surface [[#1087](https://github.com/Jaal-Yantra-Textiles/v2/issues/1087)] ([#1097](https://github.com/Jaal-Yantra-Textiles/v2/issues/1097)) ([2f4e197](https://github.com/Jaal-Yantra-Textiles/v2/commit/2f4e197abc182178662efa05ee8a0de641c970f2))


### Features

* **shipping:** admin + partner shipment tracking UI, e2e in CI [[#1118](https://github.com/Jaal-Yantra-Textiles/v2/issues/1118)] ([#1119](https://github.com/Jaal-Yantra-Textiles/v2/issues/1119)) ([5665f7a](https://github.com/Jaal-Yantra-Textiles/v2/commit/5665f7ad3baaf5329dc36e7057f90791ecd780bd)), closes [#1116](https://github.com/Jaal-Yantra-Textiles/v2/issues/1116) [#1117](https://github.com/Jaal-Yantra-Textiles/v2/issues/1117)
* **production-runs:** backfill job for historical fulfilled retail orders [[#1122](https://github.com/Jaal-Yantra-Textiles/v2/issues/1122)] ([#1128](https://github.com/Jaal-Yantra-Textiles/v2/issues/1128)) ([80cb46b](https://github.com/Jaal-Yantra-Textiles/v2/commit/80cb46be97bb1be18b0cff14ee7c8f484ecf0780)), closes [#1112](https://github.com/Jaal-Yantra-Textiles/v2/issues/1112) [#1126](https://github.com/Jaal-Yantra-Textiles/v2/issues/1126) [#1112](https://github.com/Jaal-Yantra-Textiles/v2/issues/1112) [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457) [#1126](https://github.com/Jaal-Yantra-Textiles/v2/issues/1126) [#1126](https://github.com/Jaal-Yantra-Textiles/v2/issues/1126) [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342) [pre-#1112](https://github.com/pre-/issues/1112)
* **admin:** conversation history + persistence for admin assistant [[#1092](https://github.com/Jaal-Yantra-Textiles/v2/issues/1092)] ([#1109](https://github.com/Jaal-Yantra-Textiles/v2/issues/1109)) ([7401f68](https://github.com/Jaal-Yantra-Textiles/v2/commit/7401f681cd245e2f622e78265b128cd0eb737646))
* **shipping:** international retail shipping via Shiprocket [[#1111](https://github.com/Jaal-Yantra-Textiles/v2/issues/1111)] ([#1115](https://github.com/Jaal-Yantra-Textiles/v2/issues/1115)) ([243b64c](https://github.com/Jaal-Yantra-Textiles/v2/commit/243b64ce125550ded4e7ca60f12ea34d512dccad)), closes [#772](https://github.com/Jaal-Yantra-Textiles/v2/issues/772) [#638](https://github.com/Jaal-Yantra-Textiles/v2/issues/638) [#638](https://github.com/Jaal-Yantra-Textiles/v2/issues/638) [#638](https://github.com/Jaal-Yantra-Textiles/v2/issues/638)
* **shipping:** intl currency FX conversion for Shiprocket customs [[#1111](https://github.com/Jaal-Yantra-Textiles/v2/issues/1111)] ([#1116](https://github.com/Jaal-Yantra-Textiles/v2/issues/1116)) ([7ea25af](https://github.com/Jaal-Yantra-Textiles/v2/commit/7ea25af2a4d9f4de703453067a4a9cf2bce83ff8))
* **production-runs:** retail fulfillment → product-only run + design trail [[#1112](https://github.com/Jaal-Yantra-Textiles/v2/issues/1112)] ([#1120](https://github.com/Jaal-Yantra-Textiles/v2/issues/1120)) ([f749c77](https://github.com/Jaal-Yantra-Textiles/v2/commit/f749c7724076f1b5b8d1dac95194f31c61991cc1)), closes [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342)
* **shipping:** webhook tracking sync for retail/core-order shipments [[#1111](https://github.com/Jaal-Yantra-Textiles/v2/issues/1111)] ([#1117](https://github.com/Jaal-Yantra-Textiles/v2/issues/1117)) ([d3db2cd](https://github.com/Jaal-Yantra-Textiles/v2/commit/d3db2cd8b1f0acc904b720f3687bc0f895f46f12))

# [13.65.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.64.0...v13.65.0) (2026-07-21)


### Bug Fixes

* **admin:** render assistant markdown instead of raw text [[#1092](https://github.com/Jaal-Yantra-Textiles/v2/issues/1092)] ([#1107](https://github.com/Jaal-Yantra-Textiles/v2/issues/1107)) ([3669f20](https://github.com/Jaal-Yantra-Textiles/v2/commit/3669f20366be15a56a9f26bb83fd00461b053d1b))


### Features

* **mcp:** consolidate MCP surfaces on mcp-core — store migration, admin Tier 2, V4 deprecation, [#844](https://github.com/Jaal-Yantra-Textiles/v2/issues/844) ledger [[#1092](https://github.com/Jaal-Yantra-Textiles/v2/issues/1092)] ([#1106](https://github.com/Jaal-Yantra-Textiles/v2/issues/1106)) ([fa2b664](https://github.com/Jaal-Yantra-Textiles/v2/commit/fa2b66423d7c10ddce8e9bd3ada64146ae8c0e73))

# [13.64.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.63.0...v13.64.0) (2026-07-20)


### Features

* **admin:** Admin MCP + agentic assistant (Tier 0/1) on shared mcp-core [[#1092](https://github.com/Jaal-Yantra-Textiles/v2/issues/1092)] ([#1098](https://github.com/Jaal-Yantra-Textiles/v2/issues/1098)) ([954aa41](https://github.com/Jaal-Yantra-Textiles/v2/commit/954aa417f365320143b53554966e2f9d186e0fc0)), closes [#844](https://github.com/Jaal-Yantra-Textiles/v2/issues/844)

# [13.63.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.62.0...v13.63.0) (2026-07-20)


### Bug Fixes

* **partner-emails:** fix partner resolution + branded templates with item thumbnails ([#1105](https://github.com/Jaal-Yantra-Textiles/v2/issues/1105)) ([40d9733](https://github.com/Jaal-Yantra-Textiles/v2/commit/40d973397446692686bbc0c5068440f301372446)), closes [#1102](https://github.com/Jaal-Yantra-Textiles/v2/issues/1102)
* **partner-orders:** order line-item thumbnails, wire edit actions, country backfill ([#1099](https://github.com/Jaal-Yantra-Textiles/v2/issues/1099)) ([896486b](https://github.com/Jaal-Yantra-Textiles/v2/commit/896486bd2ae9bd01647d545c95bfdb1eb62813dc)), closes [#79](https://github.com/Jaal-Yantra-Textiles/v2/issues/79)
* **email:** populate empty customer order-confirmation + partner branding ([80a06ab](https://github.com/Jaal-Yantra-Textiles/v2/commit/80a06ab0bd01ae17f6c1667416a2e01f957a0c5b))
* **partner-billing:** resolve retail partner via store.default_sales_channel_id ([bf3927a](https://github.com/Jaal-Yantra-Textiles/v2/commit/bf3927ae10c89bb65103367fdb7b37f2d47b52f0))
* **ops:** surface partner-order-* templates under the `partner` seed set ([07c8b3d](https://github.com/Jaal-Yantra-Textiles/v2/commit/07c8b3d4f3939e972358e2b5d4149802fe3c407b))


### Features

* **partner-billing:** retail order fee — 2% gateway + 15% commission ([9517f3a](https://github.com/Jaal-Yantra-Textiles/v2/commit/9517f3a83c0f82ab0f3ecf10420bc2d1d7bc9408)), closes [#79](https://github.com/Jaal-Yantra-Textiles/v2/issues/79) [#79](https://github.com/Jaal-Yantra-Textiles/v2/issues/79)

# [13.62.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.61.0...v13.62.0) (2026-07-19)


### Bug Fixes

* **crm:** resolve repos via cradle property, not container.resolve() ([#1094](https://github.com/Jaal-Yantra-Textiles/v2/issues/1094)) ([aad1e39](https://github.com/Jaal-Yantra-Textiles/v2/commit/aad1e39f651b745d62de3358fd9306fc8e2e4b23))


### Features

* **census:** cut prod /web/census/* over to the durable reader node [[#1087](https://github.com/Jaal-Yantra-Textiles/v2/issues/1087)] ([#1095](https://github.com/Jaal-Yantra-Textiles/v2/issues/1095)) ([8506cec](https://github.com/Jaal-Yantra-Textiles/v2/commit/8506cec442582655fb2258c0f28a18637a235bbb))
* **census:** inline geo payload on the index — fast map browse, no fat hydrate [[#1087](https://github.com/Jaal-Yantra-Textiles/v2/issues/1087)] ([#1096](https://github.com/Jaal-Yantra-Textiles/v2/issues/1096)) ([865ff0c](https://github.com/Jaal-Yantra-Textiles/v2/commit/865ff0c362a5198993197524a6f2dde2585ea0d4))

# [13.61.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.60.0...v13.61.0) (2026-07-19)


### Bug Fixes

* **census:** early-exit the unfiltered weaver scan at the page window ([9e2c61e](https://github.com/Jaal-Yantra-Textiles/v2/commit/9e2c61ee0562e26c2261d4d69b3ea4e5bf74493a))
* **ci:** migrate-gate step fails under bash -e when no [@medusajs](https://github.com/medusajs) dep change ([#1090](https://github.com/Jaal-Yantra-Textiles/v2/issues/1090)) ([a1e334a](https://github.com/Jaal-Yantra-Textiles/v2/commit/a1e334a371f84ad12999a606d35cb4fb84b1a743)), closes [#1082](https://github.com/Jaal-Yantra-Textiles/v2/issues/1082)
* **partners:** seed inventory levels on POST /partners/products + LLM tool guidance ([0965abd](https://github.com/Jaal-Yantra-Textiles/v2/commit/0965abdd29257f504f9e2bad82d98775132ae52d)), closes [#1079](https://github.com/Jaal-Yantra-Textiles/v2/issues/1079)
* **census:** un-freezable weaver browse + O(page) unfiltered path via idx/all ([d850963](https://github.com/Jaal-Yantra-Textiles/v2/commit/d850963314ab3b367967aff5d5f9fab032863a11))


### Features

* **crm-admin:** add Create button + RouteFocusModal to create people ([#1091](https://github.com/Jaal-Yantra-Textiles/v2/issues/1091)) ([6a5b836](https://github.com/Jaal-Yantra-Textiles/v2/commit/6a5b836c30638910f520c84a658a3a69c0aa9efb)), closes [#1088](https://github.com/Jaal-Yantra-Textiles/v2/issues/1088)
* **crm:** admin UI — People list (filters + pagination) + detail page ([#1088](https://github.com/Jaal-Yantra-Textiles/v2/issues/1088)) ([6f1dd31](https://github.com/Jaal-Yantra-Textiles/v2/commit/6f1dd3160d2cd8e7609574db930640267753b133)), closes [#1082](https://github.com/Jaal-Yantra-Textiles/v2/issues/1082)
* **partner-assistant:** expose inventory + variant/option write tools ([c7e1316](https://github.com/Jaal-Yantra-Textiles/v2/commit/c7e13162af2f46b731f8228d32216823dce3ada4))
* **partner-assistant:** expose Tiers B–F write tools (catalog/inventory/CRM/returns) ([5ebb31a](https://github.com/Jaal-Yantra-Textiles/v2/commit/5ebb31a0f7d7ea6d8d2a4f8f19e36c1a29643ab2)), closes [#1080](https://github.com/Jaal-Yantra-Textiles/v2/issues/1080) [#1080](https://github.com/Jaal-Yantra-Textiles/v2/issues/1080)
* **crm:** Hyperbee CRM → Autobase multi-writer → prod (Topology A) ([#1083](https://github.com/Jaal-Yantra-Textiles/v2/issues/1083)) ([f7052c0](https://github.com/Jaal-Yantra-Textiles/v2/commit/f7052c02bfb30b004f6b5aab282606bf7e902650)), closes [#1082](https://github.com/Jaal-Yantra-Textiles/v2/issues/1082) [#1082](https://github.com/Jaal-Yantra-Textiles/v2/issues/1082) [#1084](https://github.com/Jaal-Yantra-Textiles/v2/issues/1084)
* **census:** reader-node architecture + reader perf (LRU, parallel hydration, stats cache) ([#1089](https://github.com/Jaal-Yantra-Textiles/v2/issues/1089)) ([2b9ee18](https://github.com/Jaal-Yantra-Textiles/v2/commit/2b9ee180d1ad4309c038a993c120fe024d53b7e4)), closes [#1031](https://github.com/Jaal-Yantra-Textiles/v2/issues/1031) [#1087](https://github.com/Jaal-Yantra-Textiles/v2/issues/1087) [#1](https://github.com/Jaal-Yantra-Textiles/v2/issues/1) [#3](https://github.com/Jaal-Yantra-Textiles/v2/issues/3) [#5](https://github.com/Jaal-Yantra-Textiles/v2/issues/5) [#1087](https://github.com/Jaal-Yantra-Textiles/v2/issues/1087)
* **partner-assistant:** stop/retry controls, context compaction, richer tool data ([#1079](https://github.com/Jaal-Yantra-Textiles/v2/issues/1079)) ([75b937c](https://github.com/Jaal-Yantra-Textiles/v2/commit/75b937c1eb1ce89880fccb467194ca6b755a1f7a))

# [13.60.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.59.0...v13.60.0) (2026-07-18)


### Bug Fixes

* **storefront:** Cloudflare Workers routing (Error 1014) + getProject status ([d7bbced](https://github.com/Jaal-Yantra-Textiles/v2/commit/d7bbced54b5db2bfcaf4ccb55e291eb63bee05d8))
* **storefront-hosting:** guard shared multi-tenant project from per-partner destructive ops ([#1068](https://github.com/Jaal-Yantra-Textiles/v2/issues/1068)) ([fcd92db](https://github.com/Jaal-Yantra-Textiles/v2/commit/fcd92dbd559a856d502c41d75ac72efbd831b6be))
* **partner-ui:** invalidate both storefront queries on every mutation ([45a40d7](https://github.com/Jaal-Yantra-Textiles/v2/commit/45a40d7f23bd95987e59ca49009ff8f0be1a9394))
* **storefront-resolve:** match the custom_domain column so attached domains serve ([#1077](https://github.com/Jaal-Yantra-Textiles/v2/issues/1077)) ([334b442](https://github.com/Jaal-Yantra-Textiles/v2/commit/334b4428ee3d1caac4ce8ce00c0634b46b22520f)), closes [#1075](https://github.com/Jaal-Yantra-Textiles/v2/issues/1075)
* **partner-storefront:** repair custom-domain lifecycle + move domain out of metadata ([#1075](https://github.com/Jaal-Yantra-Textiles/v2/issues/1075)) ([82c83a8](https://github.com/Jaal-Yantra-Textiles/v2/commit/82c83a8f935b45ec433909f91ba1e937930dcb5d))
* **storefront-hosting:** thin-down does full DNS cutover + strict verify ([b2b2b03](https://github.com/Jaal-Yantra-Textiles/v2/commit/b2b2b0356db1389523efd32e9b9d598c91d17100))
* **storefront-hosting:** unbreak prod build — `*/*` in JSDoc closed the block comment ([#1070](https://github.com/Jaal-Yantra-Textiles/v2/issues/1070)) ([a4e4956](https://github.com/Jaal-Yantra-Textiles/v2/commit/a4e4956f929edf9d12ef949422b16577b5e9a95a)), closes [#1069](https://github.com/Jaal-Yantra-Textiles/v2/issues/1069)
* **storefront-hosting:** Workers Custom Domain attach must be PUT, not POST ([#1072](https://github.com/Jaal-Yantra-Textiles/v2/issues/1072)) ([6c74dcf](https://github.com/Jaal-Yantra-Textiles/v2/commit/6c74dcf2d4d6052aa39ce022de34126b5bc6e851))


### Features

* **storefront-hosting:** apex flip-only migration script ([baa626b](https://github.com/Jaal-Yantra-Textiles/v2/commit/baa626b96a42ae67406aeda7027ee72df78ef679))
* **partner-mcp:** broader dashboard reads (Tier 1) ([#1063](https://github.com/Jaal-Yantra-Textiles/v2/issues/1063)) ([eb9bb93](https://github.com/Jaal-Yantra-Textiles/v2/commit/eb9bb93559fc0827008e199d022b796d01a09712))
* **storefront-hosting:** Cloudflare for SaaS Custom Hostnames for partner-owned domains ([#1069](https://github.com/Jaal-Yantra-Textiles/v2/issues/1069)) ([15fa63a](https://github.com/Jaal-Yantra-Textiles/v2/commit/15fa63a268b6cbaf645106f8f318e9b8f61dbf76))
* **partner-mcp:** discovery + AI reads (Tier 5) ([#1067](https://github.com/Jaal-Yantra-Textiles/v2/issues/1067)) ([72c516b](https://github.com/Jaal-Yantra-Textiles/v2/commit/72c516bcb0899d698a310509aaf9a1bfbbb02e31))
* **ops:** DP job to repoint partners onto the shared storefront project ([4680362](https://github.com/Jaal-Yantra-Textiles/v2/commit/468036268b2e133debd101cf00742986548fc645))
* **partner-mcp:** inventory orders (Tier 6) ([#1074](https://github.com/Jaal-Yantra-Textiles/v2/issues/1074)) ([02700cc](https://github.com/Jaal-Yantra-Textiles/v2/commit/02700ccd38d0a508280a91fb088e0fc29d5ecc68))
* **partner-mcp:** sensitive mutations (Tier 4) ([#1066](https://github.com/Jaal-Yantra-Textiles/v2/issues/1066)) ([35cc6d0](https://github.com/Jaal-Yantra-Textiles/v2/commit/35cc6d0496dd7d3162c5b97338f074b7cdbdccc0))
* **storefront-hosting:** shared multi-tenant provisioning mode + Vercel thin-down script ([bb3b006](https://github.com/Jaal-Yantra-Textiles/v2/commit/bb3b006c2675ea13a8c066598e0ab779fc822a16))
* **partner-mcp:** store config (Tier 3) ([#1065](https://github.com/Jaal-Yantra-Textiles/v2/issues/1065)) ([34dbaf3](https://github.com/Jaal-Yantra-Textiles/v2/commit/34dbaf3f4679427f9f10f7644abc4b31df9a9c9a))
* **deployment:** store shared-project/worker config on the deployment account ([f270a03](https://github.com/Jaal-Yantra-Textiles/v2/commit/f270a03516028470789cf2b2a93b07f2b84a294c))
* **partner-mcp:** storefront management (Tier 2) ([#1064](https://github.com/Jaal-Yantra-Textiles/v2/issues/1064)) ([1a8af5a](https://github.com/Jaal-Yantra-Textiles/v2/commit/1a8af5ad33f28c923e2a6ad49635fe6f78590f8a))

# [13.59.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.58.0...v13.59.0) (2026-07-17)


### Features

* **partner-mcp:** cover the production workflow (designs, runs, products, orders) ([f3c55e0](https://github.com/Jaal-Yantra-Textiles/v2/commit/f3c55e0bf3dace475bca53c05f062b5c1ef4d326))
* **partner-mcp:** create_store tool + per-call context property ([1d26a6b](https://github.com/Jaal-Yantra-Textiles/v2/commit/1d26a6b312d13c2c0b68a2501157ae1e78afaa6c))
* **storefront:** public Host -> publishable key resolver for multi-tenant ([c4d3323](https://github.com/Jaal-Yantra-Textiles/v2/commit/c4d3323fcb7f7cacb9903e14bee12dd8b7954736))
* **storefront:** resolve alias/custom domains via website_domain ([8e813bd](https://github.com/Jaal-Yantra-Textiles/v2/commit/8e813bdcfbc2b04d3c21cf16322df11f4f814315))

# [13.58.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.57.0...v13.58.0) (2026-07-16)


### Bug Fixes

* **analytics:** website analytics filter popover + GSC search discovery scoping ([cbe40b6](https://github.com/Jaal-Yantra-Textiles/v2/commit/cbe40b634372808ef2707c5e17c350eeeb719bb8))


### Features

* **analytics:** list all matching GSC properties per website domain ([9e16579](https://github.com/Jaal-Yantra-Textiles/v2/commit/9e1657974d82281af1ca38b4eaf7c2dbddc093ad))

# [13.57.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.56.0...v13.57.0) (2026-07-16)


### Bug Fixes

* **backend:** prod-build TS2769 in partner-assistant + partner-ui-prefs services ([202d960](https://github.com/Jaal-Yantra-Textiles/v2/commit/202d9606839d331c666616445bf8466953701c05)), closes [#338](https://github.com/Jaal-Yantra-Textiles/v2/issues/338)
* **census:** resolve single weaver by census_id in /web/census/weavers ([#1031](https://github.com/Jaal-Yantra-Textiles/v2/issues/1031)) ([3e2d453](https://github.com/Jaal-Yantra-Textiles/v2/commit/3e2d453cd5a21bc40756d910b0a388942225e561))


### Features

* **partner:** AI assistant with server-persisted chat history + Partner MCP ([#338](https://github.com/Jaal-Yantra-Textiles/v2/issues/338)) ([1179686](https://github.com/Jaal-Yantra-Textiles/v2/commit/1179686714d0ef7324173cd69adf3af279e357e7))
* **census:** auto-repair data-integrity audit ([#1031](https://github.com/Jaal-Yantra-Textiles/v2/issues/1031)) ([e4a86ff](https://github.com/Jaal-Yantra-Textiles/v2/commit/e4a86ffc3efb56c1adb2b5188b14e292a77a5ab7))
* **census:** million-scale weaver traversal via secondary index ([#1031](https://github.com/Jaal-Yantra-Textiles/v2/issues/1031)) ([e2957e7](https://github.com/Jaal-Yantra-Textiles/v2/commit/e2957e70778a787f8a09ed952d0233a35852d7e0))
* **partner:** render assistant replies as markdown + data tables ([#338](https://github.com/Jaal-Yantra-Textiles/v2/issues/338)) ([c1a14b7](https://github.com/Jaal-Yantra-Textiles/v2/commit/c1a14b7f31cf7718c585bace3f496f75aa35d6dd))

# [13.56.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.55.0...v13.56.0) (2026-07-15)


### Bug Fixes

* **storefront:** await params/searchParams in design page for Next.js 16 ([#1040](https://github.com/Jaal-Yantra-Textiles/v2/issues/1040)) ([003dbad](https://github.com/Jaal-Yantra-Textiles/v2/commit/003dbad887622bdb7f5f4f56aedc24a344af7316))
* **#1031:** census in embedded P2P mode, retire Render proxy ([#1049](https://github.com/Jaal-Yantra-Textiles/v2/issues/1049)) ([052951d](https://github.com/Jaal-Yantra-Textiles/v2/commit/052951dc55e22bf4dbb411393fafa079f10154a8)), closes [#1031](https://github.com/Jaal-Yantra-Textiles/v2/issues/1031) [#1037](https://github.com/Jaal-Yantra-Textiles/v2/issues/1037)
* **storefront:** raise filter Drawer z-index above navbar ([#1042](https://github.com/Jaal-Yantra-Textiles/v2/issues/1042)) ([76f245d](https://github.com/Jaal-Yantra-Textiles/v2/commit/76f245d288953d7bcc6f3f0626d4481c62268155))
* **storefront:** replace Drawer with bottom ActionSheet for mobile filters ([#1044](https://github.com/Jaal-Yantra-Textiles/v2/issues/1044)) ([64b4b3d](https://github.com/Jaal-Yantra-Textiles/v2/commit/64b4b3d84cf397a54afd23aad8c722a7799a0fb3))
* **backend:** resolve @jytextiles/mikrohyperbee in prod Docker runtime install ([#1053](https://github.com/Jaal-Yantra-Textiles/v2/issues/1053)) ([51729df](https://github.com/Jaal-Yantra-Textiles/v2/commit/51729dfb8a6c239b07917cc51cb6e96d7f94db63))
* **#969:** settle convertible payments, paid-gate + agreement backfill ([#1047](https://github.com/Jaal-Yantra-Textiles/v2/issues/1047)) ([933ef68](https://github.com/Jaal-Yantra-Textiles/v2/commit/933ef687470431555a3809642bf6476f1b6406b1)), closes [#969](https://github.com/Jaal-Yantra-Textiles/v2/issues/969)
* **storefront:** update build command for edge runtime deployment ([1bbacd2](https://github.com/Jaal-Yantra-Textiles/v2/commit/1bbacd239d222e5441e411ba69b73a14310ebb06))
* **storefront:** update submodule to 87aa796 (add edge runtime to all routes) ([ade8e76](https://github.com/Jaal-Yantra-Textiles/v2/commit/ade8e761a231ac82bf87d0096f4b03887b36dce3))
* **storefront:** update submodule to f763353 with edge runtime webpack fix ([5a935e6](https://github.com/Jaal-Yantra-Textiles/v2/commit/5a935e6fd3642cc5fc54fb8218d193febd9f0f1d))
* **storefront-starter:** update submodule to include postbuild cache cleanup ([c7fcdff](https://github.com/Jaal-Yantra-Textiles/v2/commit/c7fcdff9fbe845f15715945f708f268836cb3123))
* **deployment:** use File instead of Blob for Workers multipart upload ([#1057](https://github.com/Jaal-Yantra-Textiles/v2/issues/1057)) ([ddc0819](https://github.com/Jaal-Yantra-Textiles/v2/commit/ddc0819fe8973887cee487ed685a2efc86f86e3e))


### Features

* **#1031:** census module — query the P2P handloom data via Medusa /web API ([#1037](https://github.com/Jaal-Yantra-Textiles/v2/issues/1037)) ([4812e8b](https://github.com/Jaal-Yantra-Textiles/v2/commit/4812e8bb75169a9c9b93541cc39625b3abd077bb)), closes [#1031](https://github.com/Jaal-Yantra-Textiles/v2/issues/1031) [#1031](https://github.com/Jaal-Yantra-Textiles/v2/issues/1031)
* **partner:** designer persona + partner-scoped LayoutComposer & progressive onboarding ([#338](https://github.com/Jaal-Yantra-Textiles/v2/issues/338)) ([#1058](https://github.com/Jaal-Yantra-Textiles/v2/issues/1058)) ([1219e8a](https://github.com/Jaal-Yantra-Textiles/v2/commit/1219e8a70c72f4c0800771c8b640e0d58812c23a))
* **storefront:** first-touch UTM/referrer cookie capture + cart metadata stamping + presence marker ([#1039](https://github.com/Jaal-Yantra-Textiles/v2/issues/1039)) ([3368016](https://github.com/Jaal-Yantra-Textiles/v2/commit/3368016e6a08db3ce24ffe55e2f1f597436b2d82))
* **deployment:** migrate storefront from next-on-pages to @opennextjs/cloudflare ([9d468ac](https://github.com/Jaal-Yantra-Textiles/v2/commit/9d468acb591377e33184961189d07bbe502c1e9c))
* **deployment:** replace CloudflarePagesProvider with CloudflareWorkersProvider ([#1052](https://github.com/Jaal-Yantra-Textiles/v2/issues/1052)) ([bc256ea](https://github.com/Jaal-Yantra-Textiles/v2/commit/bc256ea3deb1b5e1909c621666da6b8ab16ba661))

# [13.55.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.54.0...v13.55.0) (2026-07-14)


### Bug Fixes

* **social-posts:** prevent unrecognized fields error by whitelisting payload fields ([#1032](https://github.com/Jaal-Yantra-Textiles/v2/issues/1032)) ([8afdb52](https://github.com/Jaal-Yantra-Textiles/v2/commit/8afdb52c046f33f6de17e55c2da934bd461c92f5))


### Features

* **handloom-scrape:** weaver data import pipeline from Census Portal ([#1029](https://github.com/Jaal-Yantra-Textiles/v2/issues/1029)) ([13c2b03](https://github.com/Jaal-Yantra-Textiles/v2/commit/13c2b03db2c81ef2c532d3f881025d66a49dc50d)), closes [#1028](https://github.com/Jaal-Yantra-Textiles/v2/issues/1028) [#350](https://github.com/Jaal-Yantra-Textiles/v2/issues/350) [#1028](https://github.com/Jaal-Yantra-Textiles/v2/issues/1028)

# [13.54.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.53.0...v13.54.0) (2026-07-13)


### Bug Fixes

* **faire:** compute real variant availability from inventory levels (0.2.11) ([a103033](https://github.com/Jaal-Yantra-Textiles/v2/commit/a103033be90877290549ac09be368449b001260c))
* **faire:** decrypt token for taxonomy picker + automate release lockfile refloat ([521d51a](https://github.com/Jaal-Yantra-Textiles/v2/commit/521d51a9af2ca72b1b520bae40d16da96262e3d4))
* **investor-ui:** hooks-order crash on company page, paid-only cap table, drop admin feature-flags call ([43c5090](https://github.com/Jaal-Yantra-Textiles/v2/commit/43c5090a4e4b32794bd3ec32c881717a2b69c193)), closes [#310](https://github.com/Jaal-Yantra-Textiles/v2/issues/310)
* **#859:** maker story never hydrated — wrong query.graph alias + unlinked rows ([51e499f](https://github.com/Jaal-Yantra-Textiles/v2/commit/51e499f64c6954c2c664d83de361b27f12b0f66b)), closes [#859](https://github.com/Jaal-Yantra-Textiles/v2/issues/859)
* **#859:** normalize-artisan DP job 500 — query products via sales_channel side ([1a417f0](https://github.com/Jaal-Yantra-Textiles/v2/commit/1a417f036c205b64392ac6c5dca8a4fb9cd0c6a3)), closes [#859](https://github.com/Jaal-Yantra-Textiles/v2/issues/859)
* **#859:** normalize-artisan found 0 products — pivot via products_link.product ([4ab36a1](https://github.com/Jaal-Yantra-Textiles/v2/commit/4ab36a1408e60d3833da5464f43c775f6945f0a4)), closes [#859](https://github.com/Jaal-Yantra-Textiles/v2/issues/859)
* **faire:** only push inventory for real SKUs, not Medusa-id fallbacks (0.2.12) ([2e64a8c](https://github.com/Jaal-Yantra-Textiles/v2/commit/2e64a8cff8f8d9199011decf6cdbfb7827f72c8a))
* **admin:** pin drawer footers in company cap-table forms ([c257d58](https://github.com/Jaal-Yantra-Textiles/v2/commit/c257d58d7c1401f3e68a5f9aad9374903b0f475d))
* **etsy,faire:** pre-flight listing image replace + Faire multi-geo prices ([#1021](https://github.com/Jaal-Yantra-Textiles/v2/issues/1021)) ([c374399](https://github.com/Jaal-Yantra-Textiles/v2/commit/c37439995260bb05b4018db1521507ca3664be33))
* **#859:** preview route used *images (broken) → images.* — photos + maker story now hydrate ([9e7c380](https://github.com/Jaal-Yantra-Textiles/v2/commit/9e7c3806655fbc3110bda3625a1feca260fedd35)), closes [#859](https://github.com/Jaal-Yantra-Textiles/v2/issues/859)
* **#859:** preview shows thumbnail when product has no images[] relation ([bd01c93](https://github.com/Jaal-Yantra-Textiles/v2/commit/bd01c930192cec99ed23be1e9437e694971c2eb5)), closes [#859](https://github.com/Jaal-Yantra-Textiles/v2/issues/859)
* **#859:** preview-link uses core storefront domain + countryless path + robust copy ([3f707f7](https://github.com/Jaal-Yantra-Textiles/v2/commit/3f707f76d2b94310b1d8da7d359a59f0971f8b71)), closes [#859](https://github.com/Jaal-Yantra-Textiles/v2/issues/859)
* **investor-ui:** scrollable drawer bodies + in-drawer deal picker ([03644cf](https://github.com/Jaal-Yantra-Textiles/v2/commit/03644cf7f4f550fd6431a6d05fddb50e246b99eb))
* **faire:** send unit_multiplier on product create; decouple prod migrations ([#1013](https://github.com/Jaal-Yantra-Textiles/v2/issues/1013)) ([5dc7e5b](https://github.com/Jaal-Yantra-Textiles/v2/commit/5dc7e5be89eaf0fb6d5e2fe3334aa49c5540a650))
* **deploy:** set CI=true in Dockerfile so pnpm can purge stale node_modules ([8c50d0d](https://github.com/Jaal-Yantra-Textiles/v2/commit/8c50d0d124166b877acf178d170887a50bbb0aa4))
* **#859:** suppress free-shipping nudge on the private product preview ([9a6a249](https://github.com/Jaal-Yantra-Textiles/v2/commit/9a6a24993d43fcc23bd99beef6cd579ca3b28de2)), closes [#859](https://github.com/Jaal-Yantra-Textiles/v2/issues/859)
* **email:** time-based cooling fallback so newsletter winback isn't empty ([e08550f](https://github.com/Jaal-Yantra-Textiles/v2/commit/e08550f50accc009813842ed644da8f313fdbdc2))
* **migrations:** unique names for the two 20260712150000 migrations (hosting_provider missing in prod) ([#1023](https://github.com/Jaal-Yantra-Textiles/v2/issues/1023)) ([05a2cdb](https://github.com/Jaal-Yantra-Textiles/v2/commit/05a2cdb01871dc14bcd18a8e5f63caf431b79f37)), closes [#884](https://github.com/Jaal-Yantra-Textiles/v2/issues/884)


### Features

* **#859:** "Share private preview" action in partner products menu ([dca8e78](https://github.com/Jaal-Yantra-Textiles/v2/commit/dca8e78b4b2564e1d50524018f609ad4b58df14f)), closes [#859](https://github.com/Jaal-Yantra-Textiles/v2/issues/859)
* **#859:** "Share private preview" in product detail action menu ([9f4c48d](https://github.com/Jaal-Yantra-Textiles/v2/commit/9f4c48dc544606fdde88b06492b3aefd44b515e0)), closes [#859](https://github.com/Jaal-Yantra-Textiles/v2/issues/859)
* **blog-email:** add Saransh from JYT sign-off to blog subscriber template ([7cb2b36](https://github.com/Jaal-Yantra-Textiles/v2/commit/7cb2b36f34e6713e3d1ab3e9bb5b0680c464ba6d))
* **#859:** artisan proposal gate on store route + private preview page ([#1025](https://github.com/Jaal-Yantra-Textiles/v2/issues/1025)) ([152051b](https://github.com/Jaal-Yantra-Textiles/v2/commit/152051b63fd8750e997f8c6b0b9ed8de95a31986)), closes [#859](https://github.com/Jaal-Yantra-Textiles/v2/issues/859)
* **partner:** auto-bypass email verification on partner creation ([#1020](https://github.com/Jaal-Yantra-Textiles/v2/issues/1020)) ([1d3499f](https://github.com/Jaal-Yantra-Textiles/v2/commit/1d3499f102a35247e9cc703b688ef46a340d4013))
* **investor:** company/platform overview page + investor referrals + view-only access ([6769003](https://github.com/Jaal-Yantra-Textiles/v2/commit/6769003496f4e8b6440f8a24037d90b875e81f40))
* **investor:** count outstanding convertible principal as invested + make invested consistent across tabs ([748f42a](https://github.com/Jaal-Yantra-Textiles/v2/commit/748f42a07566b9377c616bebed22384f99964047))
* **etsy,faire:** delete/remove a synced listing from the sync detail page ([#1022](https://github.com/Jaal-Yantra-Textiles/v2/issues/1022)) ([c1fa29d](https://github.com/Jaal-Yantra-Textiles/v2/commit/c1fa29d37f45df69e8da909be4ebbed19bc9ab68))
* **#345:** deleteProject on all hosting adapters — storefront teardown fully auto-cleans ([b795eb4](https://github.com/Jaal-Yantra-Textiles/v2/commit/b795eb461792289d8d34c369f9dad04124dded2c)), closes [#345](https://github.com/Jaal-Yantra-Textiles/v2/issues/345)
* **investor:** gate home "Open deals" participate link for view-only investors ([1364307](https://github.com/Jaal-Yantra-Textiles/v2/commit/1364307b8b58fbcf1f43e19c33ed092094e6e9f3))
* **#859:** inline maker-story block "Made by <partner>" + revert thumbnail hack ([d2c6da3](https://github.com/Jaal-Yantra-Textiles/v2/commit/d2c6da347d209aab45c230efd9110faa0ef17bfa)), closes [#859](https://github.com/Jaal-Yantra-Textiles/v2/issues/859)
* **hosting:** multi-provider storefront provisioning with account rotation ([#884](https://github.com/Jaal-Yantra-Textiles/v2/issues/884)) ([#1019](https://github.com/Jaal-Yantra-Textiles/v2/issues/1019)) ([6ce6cc9](https://github.com/Jaal-Yantra-Textiles/v2/commit/6ce6cc91037b1ff5b67f78b8cf94a716f5187197))
* **investor:** outstanding-loan nudge on cap table + mint converted equity as fully_paid ([b22a170](https://github.com/Jaal-Yantra-Textiles/v2/commit/b22a1707ba8b8bb19ee1d8a49a74835019fb9ee8))
* **investor:** participation reject/not-followed-up states + paid-only cap table + editable round target ([91a4b8a](https://github.com/Jaal-Yantra-Textiles/v2/commit/91a4b8a39daf526c8b53c06c2a8e92e5b5045dc6))
* **winback:** scheduled visual flow to refresh winback audiences ([96aa551](https://github.com/Jaal-Yantra-Textiles/v2/commit/96aa55108169853464d449aab68e340943ef454f))
* **investor:** subscription agreement e-sign on participate ([#969](https://github.com/Jaal-Yantra-Textiles/v2/issues/969)) ([#1014](https://github.com/Jaal-Yantra-Textiles/v2/issues/1014)) ([8d87d41](https://github.com/Jaal-Yantra-Textiles/v2/commit/8d87d418567a71a648fd3139422e667b913db6af))

# [13.53.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.52.2...v13.53.0) (2026-07-12)


### Bug Fixes

* **investor:** add missing raw_ bignumber columns for SAFE/convertible cap table ([#999](https://github.com/Jaal-Yantra-Textiles/v2/issues/999)) ([c09ad02](https://github.com/Jaal-Yantra-Textiles/v2/commit/c09ad0281a96becdce74d8a198ebf1ac680eca94)), closes [#998](https://github.com/Jaal-Yantra-Textiles/v2/issues/998)
* **investor-ui:** await query refetch before navigating after onboarding submit ([#986](https://github.com/Jaal-Yantra-Textiles/v2/issues/986)) ([71f5575](https://github.com/Jaal-Yantra-Textiles/v2/commit/71f5575994ce2f87af88b527dca883c0128ecafd))
* **investor-ui:** block onboarding modal dismissal when form not completed ([#987](https://github.com/Jaal-Yantra-Textiles/v2/issues/987)) ([23f3770](https://github.com/Jaal-Yantra-Textiles/v2/commit/23f3770367a2249cd99b7f38f5727c9758e1b928))
* case mismatch between CountrySelect (lowercase) and verification region check (uppercase) ([#1007](https://github.com/Jaal-Yantra-Textiles/v2/issues/1007)) ([08f7f32](https://github.com/Jaal-Yantra-Textiles/v2/commit/08f7f32e018a6aca18b989bb94cf84cded266bb2))
* **investor-ui:** change Settings back nav to /, remove Store refs from header popup ([#1000](https://github.com/Jaal-Yantra-Textiles/v2/issues/1000)) ([854c213](https://github.com/Jaal-Yantra-Textiles/v2/commit/854c213f0ee4e290751fe4c402e57223e39308f5))
* **investor:** coerce existing auth_identity_id to string in reset branch ([d664e4a](https://github.com/Jaal-Yantra-Textiles/v2/commit/d664e4a10bc9279421e75fec4c49ec9d6297dc12))
* **faire:** getTaxonomyTypes return type — coalesce nullable cache (unblocks 0.2.7 publish) ([#979](https://github.com/Jaal-Yantra-Textiles/v2/issues/979)) ([49bf6d0](https://github.com/Jaal-Yantra-Textiles/v2/commit/49bf6d0103487d3a897c77f32d2fb2cd93d533ee))
* **partner-ui:** move language picker to bottom of login page with label ([#1002](https://github.com/Jaal-Yantra-Textiles/v2/issues/1002)) ([3279e85](https://github.com/Jaal-Yantra-Textiles/v2/commit/3279e85f84344cf378c6b57b86ea987d74749d41))
* **investor-ui:** move useRouteModal into OnboardingInner to fix context ordering ([#988](https://github.com/Jaal-Yantra-Textiles/v2/issues/988)) ([b7b879a](https://github.com/Jaal-Yantra-Textiles/v2/commit/b7b879a95bb8c74be4d0f4a4a1c0011f1e1eb968))
* **investor-ui:** move useRouteModal into OnboardingInner, restructure to match RouteFocusModal pattern ([#990](https://github.com/Jaal-Yantra-Textiles/v2/issues/990)) ([438bcbb](https://github.com/Jaal-Yantra-Textiles/v2/commit/438bcbb2733872b3dc75c3544efcbc61da4bb004))
* **deps:** pin zod to single 4.4.3 to fix dual-copy type mismatch (prod build) ([#977](https://github.com/Jaal-Yantra-Textiles/v2/issues/977)) ([f942863](https://github.com/Jaal-Yantra-Textiles/v2/commit/f94286329c86dd7a0936f40c944096b683013036))
* **investor-ui:** prevent onboarding redirect loop by making it a child route with localStorage skip ([#992](https://github.com/Jaal-Yantra-Textiles/v2/issues/992)) ([c991912](https://github.com/Jaal-Yantra-Textiles/v2/commit/c991912ce8bb825fb9ee1b107914d09d9cab1f3f)), closes [#991](https://github.com/Jaal-Yantra-Textiles/v2/issues/991)
* **build:** raise Node heap for prod build (OOM/exit 134) + add prod-parity build gate ([76e3a75](https://github.com/Jaal-Yantra-Textiles/v2/commit/76e3a75025528b7a0e4ce16a571eac2b12c5332b))
* **config:** register investor module in medusa-config.prod.ts (prod migration + boot fix) ([#980](https://github.com/Jaal-Yantra-Textiles/v2/issues/980)) ([083903e](https://github.com/Jaal-Yantra-Textiles/v2/commit/083903e96ddc065c9a87a1a02ae0ceb2c3a39ded)), closes [#978](https://github.com/Jaal-Yantra-Textiles/v2/issues/978)
* **investor-ui:** remove setCloseOnEscape(false) that prevents modal from closing ([#991](https://github.com/Jaal-Yantra-Textiles/v2/issues/991)) ([a179ec2](https://github.com/Jaal-Yantra-Textiles/v2/commit/a179ec2735b1097f7fd3a977437a22d33ea95360))
* **shipping+investor:** repair enabled_in_store visibility, manual cap-table provision, intl store defaults, faire 0.2.7, zod pin ([fc6d244](https://github.com/Jaal-Yantra-Textiles/v2/commit/fc6d2447cfb21e23230bfb039f2e7d14ac34a564)), closes [#954](https://github.com/Jaal-Yantra-Textiles/v2/issues/954)
* **investor-ui:** replace Handshake icon with RocketLaunch (doesn't exist in @medusajs/icons) ([#994](https://github.com/Jaal-Yantra-Textiles/v2/issues/994)) ([4796791](https://github.com/Jaal-Yantra-Textiles/v2/commit/479679171a076d70cb179137b521c62c9e905f15))
* **investor-ui:** restore settings dropdown link to /settings/profile ([#1003](https://github.com/Jaal-Yantra-Textiles/v2/issues/1003)) ([38de369](https://github.com/Jaal-Yantra-Textiles/v2/commit/38de36953950dac6ae101b330c9db1325035f692))
* **investor-ui:** restructure OnboardingInner to match RouteFocusModal pattern ([#989](https://github.com/Jaal-Yantra-Textiles/v2/issues/989)) ([0188160](https://github.com/Jaal-Yantra-Textiles/v2/commit/0188160498a60e1b55303f09d22a579f8b63ff3c))
* **payments:** single buyer-facing "Stripe" per partner Connect status + expose more methods ([#985](https://github.com/Jaal-Yantra-Textiles/v2/issues/985)) ([b2df94c](https://github.com/Jaal-Yantra-Textiles/v2/commit/b2df94c1c41eb924ef53d2857a3bc2a8b1703a19)), closes [#838](https://github.com/Jaal-Yantra-Textiles/v2/issues/838) [#838](https://github.com/Jaal-Yantra-Textiles/v2/issues/838)
* **ci:** sync root pnpm-lock.yaml with apps/investor-ui deps ([#976](https://github.com/Jaal-Yantra-Textiles/v2/issues/976)) ([fc3b51b](https://github.com/Jaal-Yantra-Textiles/v2/commit/fc3b51b519e5b35d016f5e9a96d92e1d84caf6cb)), closes [#969](https://github.com/Jaal-Yantra-Textiles/v2/issues/969) [#974](https://github.com/Jaal-Yantra-Textiles/v2/issues/974)
* **investor:** type register-auth step compensation as discriminated union ([#1009](https://github.com/Jaal-Yantra-Textiles/v2/issues/1009)) ([1f216e9](https://github.com/Jaal-Yantra-Textiles/v2/commit/1f216e9004961555b4132cf4e85a55a0ded67d5c))
* **#881:** winback campaign toggle + open/click implies engaged ([#1010](https://github.com/Jaal-Yantra-Textiles/v2/issues/1010)) ([2fa5c18](https://github.com/Jaal-Yantra-Textiles/v2/commit/2fa5c1863faa5817f4827906d47777a992d305ed)), closes [#881](https://github.com/Jaal-Yantra-Textiles/v2/issues/881) [#881](https://github.com/Jaal-Yantra-Textiles/v2/issues/881)


### Features

* **investor:** add country/region selector to profile settings ([#1006](https://github.com/Jaal-Yantra-Textiles/v2/issues/1006)) ([1110ab0](https://github.com/Jaal-Yantra-Textiles/v2/commit/1110ab0b2fe3917775f614372ad66db51781bc80))
* **investor:** add KYC verification settings (PAN, Aadhar, International ID) ([#1005](https://github.com/Jaal-Yantra-Textiles/v2/issues/1005)) ([e7c1132](https://github.com/Jaal-Yantra-Textiles/v2/commit/e7c113249f1c56c01514394ca04ebcb9bb1d9b98)), closes [#1004](https://github.com/Jaal-Yantra-Textiles/v2/issues/1004) [#1004](https://github.com/Jaal-Yantra-Textiles/v2/issues/1004)
* **partner-ui:** add language selector to login page ([#981](https://github.com/Jaal-Yantra-Textiles/v2/issues/981)) ([027d1f1](https://github.com/Jaal-Yantra-Textiles/v2/commit/027d1f1df5114c077629d2d54645d16ed592d565)), closes [#649](https://github.com/Jaal-Yantra-Textiles/v2/issues/649)
* **email:** add locale-based template resolution for i18n support ([#983](https://github.com/Jaal-Yantra-Textiles/v2/issues/983)) ([62d6588](https://github.com/Jaal-Yantra-Textiles/v2/commit/62d6588b688ddb514eee6c4bbaa126e7a4100fdf))
* **stats:** add seed-investor-panels maintenance job for UI-triggerable panel registry ([#995](https://github.com/Jaal-Yantra-Textiles/v2/issues/995)) ([fe3ff87](https://github.com/Jaal-Yantra-Textiles/v2/commit/fe3ff870e0293cd0c6d296b4686ac21d70f498cb))
* **investor:** cap-table ownership chart, pipeline onboarding, route-modal UX + CF Workers deploy ([#969](https://github.com/Jaal-Yantra-Textiles/v2/issues/969)) ([#974](https://github.com/Jaal-Yantra-Textiles/v2/issues/974)) ([69ba5c2](https://github.com/Jaal-Yantra-Textiles/v2/commit/69ba5c2dadefcb9768a3af3d99f6311275179c1c)), closes [#937](https://github.com/Jaal-Yantra-Textiles/v2/issues/937) [#937](https://github.com/Jaal-Yantra-Textiles/v2/issues/937) [#937](https://github.com/Jaal-Yantra-Textiles/v2/issues/937)
* **shipping:** Carrier Select for Shiprocket/Delhivery across admin, partner, inventory-orders, order-fulfillment ([#973](https://github.com/Jaal-Yantra-Textiles/v2/issues/973)) ([b19042f](https://github.com/Jaal-Yantra-Textiles/v2/commit/b19042f85e6d40ca66df6538d2acda9ff7a6f7fc)), closes [#649](https://github.com/Jaal-Yantra-Textiles/v2/issues/649) [#975](https://github.com/Jaal-Yantra-Textiles/v2/issues/975)
* **investor:** CCPS/iSAFE instrument + convertible→equity/CCPS conversion engine ([#1004](https://github.com/Jaal-Yantra-Textiles/v2/issues/1004)) ([63d340f](https://github.com/Jaal-Yantra-Textiles/v2/commit/63d340f999b782141c81b24dbe77775d7f18606c)), closes [#969](https://github.com/Jaal-Yantra-Textiles/v2/issues/969)
* **email:** floor each provider to a daily minimum before greedy fill ([ace17fc](https://github.com/Jaal-Yantra-Textiles/v2/commit/ace17fcdf339525c8cd8c8be4a59627688a7bec4))
* **shipping:** international + domestic shipping DP for partner storefronts (DHL + manual + Delhivery) ([#954](https://github.com/Jaal-Yantra-Textiles/v2/issues/954)) ([#962](https://github.com/Jaal-Yantra-Textiles/v2/issues/962)) ([84d6c21](https://github.com/Jaal-Yantra-Textiles/v2/commit/84d6c218eb624e60d68d5f6c3a8718d2caae61d6))
* **faire,etsy:** overlay drawers, Faire taxonomy via Product Type, Etsy bulk UI ([#1008](https://github.com/Jaal-Yantra-Textiles/v2/issues/1008)) ([20bbee8](https://github.com/Jaal-Yantra-Textiles/v2/commit/20bbee80bf2c04e9ffe6e538cba7ed35fddc664b))
* **shipping:** partner-shipping backfill as a Data Plumbing job ([#954](https://github.com/Jaal-Yantra-Textiles/v2/issues/954)/[#649](https://github.com/Jaal-Yantra-Textiles/v2/issues/649)) ([#978](https://github.com/Jaal-Yantra-Textiles/v2/issues/978)) ([dfa3a22](https://github.com/Jaal-Yantra-Textiles/v2/commit/dfa3a22b6bce2d6ee3f1af7763f5cc1c4cfb5392)), closes [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457)
* **investor:** projections tab (marketing metrics + own position) + SAFE stake tagging ([#984](https://github.com/Jaal-Yantra-Textiles/v2/issues/984)) ([f6f7c1a](https://github.com/Jaal-Yantra-Textiles/v2/commit/f6f7c1a0a72e35ed630c516a929db5c3c7ffedcd))
* **investor:** re-invite existing investors instead of failing on existing auth ([#1001](https://github.com/Jaal-Yantra-Textiles/v2/issues/1001)) ([6b3b9a7](https://github.com/Jaal-Yantra-Textiles/v2/commit/6b3b9a78d6149499a3d83edb824d37574a5827e5))
* **investor-ui:** refactor route pages to use Section Layouts + add company detail route ([#993](https://github.com/Jaal-Yantra-Textiles/v2/issues/993)) ([a769d4a](https://github.com/Jaal-Yantra-Textiles/v2/commit/a769d4ae9691c421fb66c5111ccfa2928a589d8a))
* **artisan:** S3 made-to-order & maker-story product detail ([#859](https://github.com/Jaal-Yantra-Textiles/v2/issues/859)/[#862](https://github.com/Jaal-Yantra-Textiles/v2/issues/862)) ([05c2f59](https://github.com/Jaal-Yantra-Textiles/v2/commit/05c2f59a82c3be78b05b08a39252ce31c1a73884)), closes [#985](https://github.com/Jaal-Yantra-Textiles/v2/issues/985)
* **investor:** SAFE instruments, publishable SAFE rounds, expense & commission panels ([#998](https://github.com/Jaal-Yantra-Textiles/v2/issues/998)) ([3efff7a](https://github.com/Jaal-Yantra-Textiles/v2/commit/3efff7a06967e6790664457551210bf73fa32038))
* **investor-ui:** update login title to 'Welcome to Invest App' ([f2b0923](https://github.com/Jaal-Yantra-Textiles/v2/commit/f2b092306d438908095b4ac082c8f55040299c8c))

## [13.52.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.52.1...v13.52.2) (2026-07-10)


### Bug Fixes

* **faire:** MedusaError in sync, taxonomy picker, shipping field, readiness fixes ([#972](https://github.com/Jaal-Yantra-Textiles/v2/issues/972)) ([282c77a](https://github.com/Jaal-Yantra-Textiles/v2/commit/282c77a8bf43dcebf75640dc978dda7599bf9360))

## [13.52.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.52.0...v13.52.1) (2026-07-10)


### Bug Fixes

* **faire:** v2 payload + taxonomy + inventory + pagination + order-ingest — 0.2.6 ([#937](https://github.com/Jaal-Yantra-Textiles/v2/issues/937)) ([302f041](https://github.com/Jaal-Yantra-Textiles/v2/commit/302f041248fb4d37d19afe82f825cec2b750779a))

# [13.52.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.51.0...v13.52.0) (2026-07-09)


### Bug Fixes

* **faire:** revoke on disconnect, encrypt tokens at rest, bulk ops in modal ([#937](https://github.com/Jaal-Yantra-Textiles/v2/issues/937)) ([#966](https://github.com/Jaal-Yantra-Textiles/v2/issues/966)) ([cb74358](https://github.com/Jaal-Yantra-Textiles/v2/commit/cb74358a3fba943ff697cca1d622b22b04a5c1ab))
* **faire:** robust OAuth code exchange on login callback ([#937](https://github.com/Jaal-Yantra-Textiles/v2/issues/937)) ([#960](https://github.com/Jaal-Yantra-Textiles/v2/issues/960)) ([4f5e965](https://github.com/Jaal-Yantra-Textiles/v2/commit/4f5e9658f1159988fd0b0d5bf5d89032a29eeea6))
* **faire:** self-heal dropped OAuth + drop dead webhook model — 0.2.4 ([#937](https://github.com/Jaal-Yantra-Textiles/v2/issues/937)) ([#967](https://github.com/Jaal-Yantra-Textiles/v2/issues/967)) ([aed4762](https://github.com/Jaal-Yantra-Textiles/v2/commit/aed4762b4496616ddf185a5b8b20d88021cb24ba)), closes [#957](https://github.com/Jaal-Yantra-Textiles/v2/issues/957)


### Features

* **faire:** bulk products page for Faire store sync ([#937](https://github.com/Jaal-Yantra-Textiles/v2/issues/937)) ([#961](https://github.com/Jaal-Yantra-Textiles/v2/issues/961)) ([84e1e43](https://github.com/Jaal-Yantra-Textiles/v2/commit/84e1e43a7bd0109e83d1edfec7d5513d197cae34))
* **faire:** per-account auth mode + API-key connect UI — 0.2.5 ([#937](https://github.com/Jaal-Yantra-Textiles/v2/issues/937)) ([#968](https://github.com/Jaal-Yantra-Textiles/v2/issues/968)) ([78af889](https://github.com/Jaal-Yantra-Textiles/v2/commit/78af8897976f01bae4c2bd569bbe0d269a8b2b25))


### BREAKING CHANGES

* **faire:** stored connections.

- Model: add `auth_mode` ('oauth' | 'apiKey', default 'oauth') to
  faire_sync_account + migration. The client's auth header (X-FAIRE-OAUTH-
  ACCESS-TOKEN vs X-FAIRE-ACCESS-TOKEN) is now driven per-account, not by a
  global env, so both connection types coexist.
- Service: getClient(authModeOverride?) builds a client for a given mode;
  saveAccount persists the mode; connectWithApiKey forces apiKey + stores it;
  completeOAuth stores oauth; disconnect only revokes OAuth tokens (API keys
  aren't revocable); startOAuth no longer gated on a global mode.
- Workflows: product-sync + bulk-order-pull build the client from the account's
  auth_mode.
- Admin UI: the Connect button is now a DropdownMenu — "Connect with OAuth" and
  "Connect with API key (private)"; the API-key option opens a Drawer to paste
  the key (wired to the existing /admin/faire/auth/api-key route).

15/15 unit tests pass; full plugin build (incl. admin) compiles clean.

Co-authored-by: Saransh Sharma <Saransh Sharma>
Co-authored-by: Claude Opus 4.8 (1M context) <noreply@anthropic.com>

# [13.51.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.50.0...v13.51.0) (2026-07-09)


### Bug Fixes

* **#946:** blog-email variant parity — shared payload for test-send + production ([#953](https://github.com/Jaal-Yantra-Textiles/v2/issues/953)) ([14ec3cd](https://github.com/Jaal-Yantra-Textiles/v2/commit/14ec3cd70e94353126d1537141328a638e711464)), closes [#946](https://github.com/Jaal-Yantra-Textiles/v2/issues/946) [#946](https://github.com/Jaal-Yantra-Textiles/v2/issues/946) [#946](https://github.com/Jaal-Yantra-Textiles/v2/issues/946)
* **inventory-orders:** fetch-all picker catalog to remove limit truncation ([#947](https://github.com/Jaal-Yantra-Textiles/v2/issues/947)) ([#951](https://github.com/Jaal-Yantra-Textiles/v2/issues/951)) ([de8c11f](https://github.com/Jaal-Yantra-Textiles/v2/commit/de8c11fe4e8cf25437569f3b4deb481ee17dfe6d))
* **ci:** pin npm@11.18.0 for plugin publish — npm 12 breaks provenance ([#955](https://github.com/Jaal-Yantra-Textiles/v2/issues/955)) ([3ceac2d](https://github.com/Jaal-Yantra-Textiles/v2/commit/3ceac2d1202eedc23457cac13e7db6880e7d350f))


### Features

* **faire:** bidirectional Faire store sync plugin ([#937](https://github.com/Jaal-Yantra-Textiles/v2/issues/937)) ([#950](https://github.com/Jaal-Yantra-Textiles/v2/issues/950)) ([addc9d7](https://github.com/Jaal-Yantra-Textiles/v2/commit/addc9d731798cf910349b24655ad2fba4221d12d)), closes [#948](https://github.com/Jaal-Yantra-Textiles/v2/issues/948) [#952](https://github.com/Jaal-Yantra-Textiles/v2/issues/952) [#952](https://github.com/Jaal-Yantra-Textiles/v2/issues/952)

# [13.50.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.49.0...v13.50.0) (2026-07-08)


### Features

* **theme-editor:** LLM chat with propose-then-apply UX ([#339](https://github.com/Jaal-Yantra-Textiles/v2/issues/339)) ([#948](https://github.com/Jaal-Yantra-Textiles/v2/issues/948)) ([283d554](https://github.com/Jaal-Yantra-Textiles/v2/commit/283d554871bb33d01942e44ca9b28d44c9d6f74c))

# [13.49.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.48.0...v13.49.0) (2026-07-07)


### Bug Fixes

* **google-ads:** correct v24 GAQL field names (UNRECOGNIZED_FIELD) ([#921](https://github.com/Jaal-Yantra-Textiles/v2/issues/921)) ([91a72d4](https://github.com/Jaal-Yantra-Textiles/v2/commit/91a72d4dac5256bea9357c77fb1d79ea1b2ef885)), closes [#918](https://github.com/Jaal-Yantra-Textiles/v2/issues/918)
* **google-ads:** date-range sync via BETWEEN — any window / full history ([#923](https://github.com/Jaal-Yantra-Textiles/v2/issues/923)) ([6ae593a](https://github.com/Jaal-Yantra-Textiles/v2/commit/6ae593a3837e7c266827ea8276a6aaf0aca9edef))
* **designs:** populate size_sets on AI-created designs + backfill legacy custom_sizes ([#929](https://github.com/Jaal-Yantra-Textiles/v2/issues/929)) ([e6964a3](https://github.com/Jaal-Yantra-Textiles/v2/commit/e6964a310dda1b7c5f7fb724e3ae5ec77d965ac9))
* **etsy:** return-policy label + settings as its own route; consume plugin [@latest](https://github.com/latest) ([#926](https://github.com/Jaal-Yantra-Textiles/v2/issues/926)) ([a2f1b14](https://github.com/Jaal-Yantra-Textiles/v2/commit/a2f1b14cb05588d34204e02eebc52ee8513befad))


### Features

* **partner:** action-oriented work tabs on the Design list ([#6](https://github.com/Jaal-Yantra-Textiles/v2/issues/6)) ([#932](https://github.com/Jaal-Yantra-Textiles/v2/issues/932)) ([d599c75](https://github.com/Jaal-Yantra-Textiles/v2/commit/d599c75aedd6c49449c6bf582005db4db0ba0693))
* **google-ads:** durable insights + PMax asset-groups + ad-planning bridge + base-currency ([#933](https://github.com/Jaal-Yantra-Textiles/v2/issues/933)) ([e34298c](https://github.com/Jaal-Yantra-Textiles/v2/commit/e34298cdf2bc47ba35769e9b7f4d3ec2539cf496)), closes [#925](https://github.com/Jaal-Yantra-Textiles/v2/issues/925)
* **partner-ui:** mobile-responsive section headers, key/value rows & table toolbar ([#930](https://github.com/Jaal-Yantra-Textiles/v2/issues/930)) ([283dfae](https://github.com/Jaal-Yantra-Textiles/v2/commit/283dfae2bdd1e91f38b8f2c55aacb6069a876d6b))
* **partner-designs:** partner-entered production cost + 10% JYT platform fee ([#922](https://github.com/Jaal-Yantra-Textiles/v2/issues/922)) ([ec8498d](https://github.com/Jaal-Yantra-Textiles/v2/commit/ec8498d6541c0807c1d0d1147610ea8fb426b099))
* **design-cost:** per-material commission + 600 INR default material cost ([#927](https://github.com/Jaal-Yantra-Textiles/v2/issues/927)) ([7067a41](https://github.com/Jaal-Yantra-Textiles/v2/commit/7067a4121345856d379e686e149f1690da956c7f)), closes [#922](https://github.com/Jaal-Yantra-Textiles/v2/issues/922)
* **partner-ui:** production-cost input + platform-fee line on design cost panel ([#924](https://github.com/Jaal-Yantra-Textiles/v2/issues/924)) ([6246927](https://github.com/Jaal-Yantra-Textiles/v2/commit/62469270d6380039646fd4d6a8cd99f7d41b37bb)), closes [#922](https://github.com/Jaal-Yantra-Textiles/v2/issues/922)
* **partner-ui:** render the FULL design manager nested inside the order ([#931](https://github.com/Jaal-Yantra-Textiles/v2/issues/931)) ([2371d08](https://github.com/Jaal-Yantra-Textiles/v2/commit/2371d08db771f43611998b601f51a06b3e9263f8))
* **partner-ui:** surface design sizes + BOM on order, gate cost to owner ([#928](https://github.com/Jaal-Yantra-Textiles/v2/issues/928)) ([023ae7b](https://github.com/Jaal-Yantra-Textiles/v2/commit/023ae7b309db9b4a16d21090c587daadab710d31)), closes [#1](https://github.com/Jaal-Yantra-Textiles/v2/issues/1) [#3](https://github.com/Jaal-Yantra-Textiles/v2/issues/3) [#5](https://github.com/Jaal-Yantra-Textiles/v2/issues/5)

# [13.48.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.47.1...v13.48.0) (2026-07-07)


### Bug Fixes

* **build:** cast logger from container.resolve as Logger type ([#899](https://github.com/Jaal-Yantra-Textiles/v2/issues/899)) ([08347f6](https://github.com/Jaal-Yantra-Textiles/v2/commit/08347f6813ecab967e01ae95a54ae16efe21737f))
* **ucp:** catalog pricing, dynamic multi-currency & spec conformance ([#912](https://github.com/Jaal-Yantra-Textiles/v2/issues/912)) ([38a6d15](https://github.com/Jaal-Yantra-Textiles/v2/commit/38a6d15884903ba164fbed2caf7f31437d6fbe7c)), closes [#905](https://github.com/Jaal-Yantra-Textiles/v2/issues/905)
* **storefront:** force corepack (pnpm 10) on Vercel to fix lockfile checksum mismatch ([#910](https://github.com/Jaal-Yantra-Textiles/v2/issues/910)) ([ed07317](https://github.com/Jaal-Yantra-Textiles/v2/commit/ed07317223e98cd5f7de0fd2948cbfc769195b40))
* **ops:** make audience backfill converge instead of re-writing every row ([#915](https://github.com/Jaal-Yantra-Textiles/v2/issues/915)) ([e23b96f](https://github.com/Jaal-Yantra-Textiles/v2/commit/e23b96fbea5906584e372bd2834c22266a40791b))
* **etsy:** pricing/currency + batch, webhooks, order ingest & lifecycle ([#796](https://github.com/Jaal-Yantra-Textiles/v2/issues/796)) ([#908](https://github.com/Jaal-Yantra-Textiles/v2/issues/908)) ([bdf3c80](https://github.com/Jaal-Yantra-Textiles/v2/commit/bdf3c8053ad05ff7979b7f0f3e29867737f4c655)), closes [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892)
* **storefront:** scope Vercel install to @jyt/storefront + drop frozen check ([#911](https://github.com/Jaal-Yantra-Textiles/v2/issues/911)) ([7ef7d76](https://github.com/Jaal-Yantra-Textiles/v2/commit/7ef7d76fc1621b42eb1ae5e9c8363686d6b1a04a))
* **ui:** show GSC card when impressions exist but clicks are zero ([#900](https://github.com/Jaal-Yantra-Textiles/v2/issues/900)) ([6262586](https://github.com/Jaal-Yantra-Textiles/v2/commit/6262586ee46c168d0736498bbb9e88d4a6cd369f))
* **analytics:** show GSC data when clicks are zero ([#901](https://github.com/Jaal-Yantra-Textiles/v2/issues/901)) ([db791e6](https://github.com/Jaal-Yantra-Textiles/v2/commit/db791e655b7afc49dcaf2f46182bc3291a28ff09))
* **google-ads:** surface searchStream 400 reason + skip metrics for manager accounts ([#918](https://github.com/Jaal-Yantra-Textiles/v2/issues/918)) ([04651c7](https://github.com/Jaal-Yantra-Textiles/v2/commit/04651c70f58d3df22f596788cdca1a743a64d5db))
* **#796:** wire Etsy OAuth SSM secrets into copilot server+worker manifests ([#896](https://github.com/Jaal-Yantra-Textiles/v2/issues/896)) ([8609d1f](https://github.com/Jaal-Yantra-Textiles/v2/commit/8609d1fc79dea671f462b4646c38ab9c7fbf2a99)), closes [#796](https://github.com/Jaal-Yantra-Textiles/v2/issues/796)


### Features

* **#892:** AI tech-pack moodboard — FreeSewing engine, self-serve tech-packs, provider-agnostic AI redesign ([#907](https://github.com/Jaal-Yantra-Textiles/v2/issues/907)) ([153a4bf](https://github.com/Jaal-Yantra-Textiles/v2/commit/153a4bffe647ea68e8feca7547bc3d669684cd05)), closes [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892) [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892) [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892) [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892) [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892) [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892) [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892) [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892) [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892) [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892) [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892) [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892) [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892) [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892) [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892) [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892) [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892)
* customer-design unlink + moodboard polish (redesign role, fashion-lib cleanup, construction presets) ([#914](https://github.com/Jaal-Yantra-Textiles/v2/issues/914)) ([ed0ab1b](https://github.com/Jaal-Yantra-Textiles/v2/commit/ed0ab1b0a1f88e65598709b8b42ea81142c6e5c9)), closes [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892)
* **email:** engagement-based soft-suppression — capture opens/clicks, drop dormant from bulk, queue win-back ([#916](https://github.com/Jaal-Yantra-Textiles/v2/issues/916)) ([#917](https://github.com/Jaal-Yantra-Textiles/v2/issues/917)) ([4f0bb64](https://github.com/Jaal-Yantra-Textiles/v2/commit/4f0bb64a2ee7e877878cd30bda7a20d278433dc9)), closes [#839](https://github.com/Jaal-Yantra-Textiles/v2/issues/839) [#839](https://github.com/Jaal-Yantra-Textiles/v2/issues/839) [#881](https://github.com/Jaal-Yantra-Textiles/v2/issues/881)
* **analytics:** GSC Search Console analytics card with E2E tests ([#897](https://github.com/Jaal-Yantra-Textiles/v2/issues/897)) ([fd49ee6](https://github.com/Jaal-Yantra-Textiles/v2/commit/fd49ee636d11650e86734af77a0a43244932f638))
* **ucp:** port MCP store API to Universal Commerce Protocol (UCP) ([#905](https://github.com/Jaal-Yantra-Textiles/v2/issues/905)) ([72affff](https://github.com/Jaal-Yantra-Textiles/v2/commit/72affff162607ae5780d799180b17eb278c324b7))
* **#892:** S1 — AI tech-pack scene-builder (pure lib) ([#895](https://github.com/Jaal-Yantra-Textiles/v2/issues/895)) ([2798976](https://github.com/Jaal-Yantra-Textiles/v2/commit/2798976465c35f2140fc3f3ab7c3d49e69ed552b)), closes [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892) [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892) [#892](https://github.com/Jaal-Yantra-Textiles/v2/issues/892)
* **partner-ui:** surface + highlight design sizes in the design manager ([#919](https://github.com/Jaal-Yantra-Textiles/v2/issues/919)) ([81cdb12](https://github.com/Jaal-Yantra-Textiles/v2/commit/81cdb12f44ac9fac518eecb55c90e710ce16c5f7))

## [13.47.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.47.0...v13.47.1) (2026-07-05)


### Bug Fixes

* **socials:** GBM reads "Not connected" + bindings drawers disabled after secret redaction ([a26be07](https://github.com/Jaal-Yantra-Textiles/v2/commit/a26be07a4fbc547612c084b5734394b36c95bc22))

# [13.47.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.46.0...v13.47.0) (2026-07-04)


### Bug Fixes

* **#879:** admin Partners search box — wire q into usePartners + reset page on filter ([5b66fca](https://github.com/Jaal-Yantra-Textiles/v2/commit/5b66fcad59eb3e55dbd5e9abe75f51e863481547)), closes [#879](https://github.com/Jaal-Yantra-Textiles/v2/issues/879)
* **#861:** align supplier Switch row with the wizard's toggle pattern ([#880](https://github.com/Jaal-Yantra-Textiles/v2/issues/880)) ([82120bf](https://github.com/Jaal-Yantra-Textiles/v2/commit/82120bfc9f8f6344a4936ed1e884589067da01b2)), closes [#861](https://github.com/Jaal-Yantra-Textiles/v2/issues/861)
* **#861:** artisan review flow — drop $env from execute_code sandbox (runtime E2E) ([22dee42](https://github.com/Jaal-Yantra-Textiles/v2/commit/22dee4289a5273bf6bb36d2d6791ea568c4eb922)), closes [#861](https://github.com/Jaal-Yantra-Textiles/v2/issues/861)
* **#858:** backfill partner email-verification + login 'not verified' UI ([#868](https://github.com/Jaal-Yantra-Textiles/v2/issues/868)) ([de56e63](https://github.com/Jaal-Yantra-Textiles/v2/commit/de56e63799c25a2326d10d17f52e38161b8f46b4)), closes [#858](https://github.com/Jaal-Yantra-Textiles/v2/issues/858) [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457) [#858](https://github.com/Jaal-Yantra-Textiles/v2/issues/858) [#858](https://github.com/Jaal-Yantra-Textiles/v2/issues/858)
* **#838:** declare `stripe` as a direct backend dep — POST stripe-connect 500 in prod ([2e79365](https://github.com/Jaal-Yantra-Textiles/v2/commit/2e79365ee1bca1c6bc5d80454e9d4a1c8e2963f4)), closes [#838](https://github.com/Jaal-Yantra-Textiles/v2/issues/838)
* design inventory raw-material search — search the whole catalogue, not the loaded 100 ([b614819](https://github.com/Jaal-Yantra-Textiles/v2/commit/b6148198f4e2141718fb6d0a06385a52623e42f8))
* **fx:** fanout on all partner price-write paths + Data Plumbing replay + save toast ([#863](https://github.com/Jaal-Yantra-Textiles/v2/issues/863)) ([cc05786](https://github.com/Jaal-Yantra-Textiles/v2/commit/cc05786059a9c52013b411755fedce8098a9f429))
* **shiprocket:** flatten address into line 1 on pickup register (mirror dashboard) ([05682c3](https://github.com/Jaal-Yantra-Textiles/v2/commit/05682c3c34d4b4046f1a89f7adf4fa46343154be))
* **socials:** Google client_secret/developer_token read "Not set" after secret redaction ([6f62b43](https://github.com/Jaal-Yantra-Textiles/v2/commit/6f62b43134d29f319a5fc45e590b46b78f263ebf)), closes [#32](https://github.com/Jaal-Yantra-Textiles/v2/issues/32)
* **#772:** partner core-order labels ship from the partner's own location + cancelled-carrier-order retry ([522f92b](https://github.com/Jaal-Yantra-Textiles/v2/commit/522f92be1dee846cb5872dbf798a69537cd31ba9)), closes [#772](https://github.com/Jaal-Yantra-Textiles/v2/issues/772) [#638](https://github.com/Jaal-Yantra-Textiles/v2/issues/638) [#638](https://github.com/Jaal-Yantra-Textiles/v2/issues/638)
* **shiprocket:** pass L/B/H to the courier — map breadth→width + partner UI dims ([#869](https://github.com/Jaal-Yantra-Textiles/v2/issues/869)) ([597b693](https://github.com/Jaal-Yantra-Textiles/v2/commit/597b693ee2200c34c973aa2109bb3b44e5c4f5c5)), closes [#772](https://github.com/Jaal-Yantra-Textiles/v2/issues/772)
* **shiprocket:** pass partner/admin email to pickup + persist phone on partner location update ([55aec0b](https://github.com/Jaal-Yantra-Textiles/v2/commit/55aec0b964ae7edfddedddea46ff3b562a063286))
* **#772:** pickup = the order's from_location, never another warehouse + first-class inventory shipments ([740a2b2](https://github.com/Jaal-Yantra-Textiles/v2/commit/740a2b240163533f19dff14cf7a2aa17b8899491)), closes [#772](https://github.com/Jaal-Yantra-Textiles/v2/issues/772)
* **#772:** rates origin = the order's from_location + repair path for a mispicked source ([f04e071](https://github.com/Jaal-Yantra-Textiles/v2/commit/f04e07193c14361d5496c625f631ca4e5389ca32)), closes [#772](https://github.com/Jaal-Yantra-Textiles/v2/issues/772) [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778) [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457)
* **shiprocket:** resolve inventory-order shipment destination from to-location ([#772](https://github.com/Jaal-Yantra-Textiles/v2/issues/772)) ([#864](https://github.com/Jaal-Yantra-Textiles/v2/issues/864)) ([d8c9a55](https://github.com/Jaal-Yantra-Textiles/v2/commit/d8c9a559db825e5c7ca868563344f3e2e72d9487))
* **#840:** seed-email-templates can overwrite — push the redesigned blog email live ([#885](https://github.com/Jaal-Yantra-Textiles/v2/issues/885)) ([5846518](https://github.com/Jaal-Yantra-Textiles/v2/commit/584651835f3a06b839f9fef9434c20e82336b7a0)), closes [#840](https://github.com/Jaal-Yantra-Textiles/v2/issues/840) [#840](https://github.com/Jaal-Yantra-Textiles/v2/issues/840)
* **#691:** serve Newsletter pages on the web API so emailed links open ([34dead8](https://github.com/Jaal-Yantra-Textiles/v2/commit/34dead85aaee8dc802cdc54942da8aa0734e00ec)), closes [#691](https://github.com/Jaal-Yantra-Textiles/v2/issues/691)
* **shiprocket:** use real per-line SKU + colour identity for inventory shipments ([#772](https://github.com/Jaal-Yantra-Textiles/v2/issues/772)/[#817](https://github.com/Jaal-Yantra-Textiles/v2/issues/817)) ([#866](https://github.com/Jaal-Yantra-Textiles/v2/issues/866)) ([459b9fd](https://github.com/Jaal-Yantra-Textiles/v2/commit/459b9fde3f216843fac0adbd0c97e41dd29c8cf6)), closes [#68](https://github.com/Jaal-Yantra-Textiles/v2/issues/68)


### Features

* **partner-ui:** 'How you'll sell' onboarding step ([#860](https://github.com/Jaal-Yantra-Textiles/v2/issues/860)) ([#867](https://github.com/Jaal-Yantra-Textiles/v2/issues/867)) ([47ed487](https://github.com/Jaal-Yantra-Textiles/v2/commit/47ed48794acb8a2b8abc790e03cdba260ee7b795)), closes [#859](https://github.com/Jaal-Yantra-Textiles/v2/issues/859) [#859](https://github.com/Jaal-Yantra-Textiles/v2/issues/859)
* **#861:** artisan approval events + env-based core channel ([#875](https://github.com/Jaal-Yantra-Textiles/v2/issues/875)) ([456c66c](https://github.com/Jaal-Yantra-Textiles/v2/commit/456c66cf441ffbb07ec3c20b8abff17d81010f3f)), closes [#861](https://github.com/Jaal-Yantra-Textiles/v2/issues/861)
* **#861:** artisan product review — admin approve/reject widget, reason + re-submit, email visual flow ([1b636a1](https://github.com/Jaal-Yantra-Textiles/v2/commit/1b636a14f225bf00813f19e881dff10a771c7f32)), closes [#861](https://github.com/Jaal-Yantra-Textiles/v2/issues/861) [#859](https://github.com/Jaal-Yantra-Textiles/v2/issues/859) [#861](https://github.com/Jaal-Yantra-Textiles/v2/issues/861)
* **#861:** artisan proposal spine — proposed on create + cross-list on publish ([#874](https://github.com/Jaal-Yantra-Textiles/v2/issues/874)) ([b1b3b72](https://github.com/Jaal-Yantra-Textiles/v2/commit/b1b3b722dc057bb6307491cfce2a9c853a33b975)), closes [#861](https://github.com/Jaal-Yantra-Textiles/v2/issues/861) [#859](https://github.com/Jaal-Yantra-Textiles/v2/issues/859)
* **#881:** audience backfill job + composition endpoint ([#883](https://github.com/Jaal-Yantra-Textiles/v2/issues/883)) ([e2aeee6](https://github.com/Jaal-Yantra-Textiles/v2/commit/e2aeee634dc67d384f78cebdcab80382fb299215)), closes [#881](https://github.com/Jaal-Yantra-Textiles/v2/issues/881)
* **#888:** carrier tracking webhook → inventory shipment/order status automation ([#889](https://github.com/Jaal-Yantra-Textiles/v2/issues/889)) ([e7f37c5](https://github.com/Jaal-Yantra-Textiles/v2/commit/e7f37c5253b99c0c0abb439336d9a71ebc163c55)), closes [#888](https://github.com/Jaal-Yantra-Textiles/v2/issues/888) [#888](https://github.com/Jaal-Yantra-Textiles/v2/issues/888) [#886](https://github.com/Jaal-Yantra-Textiles/v2/issues/886) [#771](https://github.com/Jaal-Yantra-Textiles/v2/issues/771) [#888](https://github.com/Jaal-Yantra-Textiles/v2/issues/888)
* **shiprocket:** courier picker UI for inventory-order shipments (admin + partner) ([#872](https://github.com/Jaal-Yantra-Textiles/v2/issues/872)) ([fe62c00](https://github.com/Jaal-Yantra-Textiles/v2/commit/fe62c001d2df6ce777edcc771b2cdc14a1a61099)), closes [#641](https://github.com/Jaal-Yantra-Textiles/v2/issues/641) [#772](https://github.com/Jaal-Yantra-Textiles/v2/issues/772) [#641](https://github.com/Jaal-Yantra-Textiles/v2/issues/641)
* **partner-auth:** email verification on registration (native Medusa 2.16+) ([#858](https://github.com/Jaal-Yantra-Textiles/v2/issues/858)) ([1e7678f](https://github.com/Jaal-Yantra-Textiles/v2/commit/1e7678f647476feb16868f655704c713af721d88)), closes [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457)
* **#861:** gate onboarding on the Selling step + supplier capability ([#877](https://github.com/Jaal-Yantra-Textiles/v2/issues/877)) ([5656288](https://github.com/Jaal-Yantra-Textiles/v2/commit/565628884421469997a99ec865cf2c3c0397aaf5)), closes [#861](https://github.com/Jaal-Yantra-Textiles/v2/issues/861)
* **shiprocket:** inventory-order courier rates endpoint + shipment integration tests ([#871](https://github.com/Jaal-Yantra-Textiles/v2/issues/871)) ([ef6ff5f](https://github.com/Jaal-Yantra-Textiles/v2/commit/ef6ff5fe9e388d0e2a8c7fc24eaef40740a4c8b9)), closes [#641](https://github.com/Jaal-Yantra-Textiles/v2/issues/641) [#864](https://github.com/Jaal-Yantra-Textiles/v2/issues/864) [#864](https://github.com/Jaal-Yantra-Textiles/v2/issues/864) [#869](https://github.com/Jaal-Yantra-Textiles/v2/issues/869) [#866](https://github.com/Jaal-Yantra-Textiles/v2/issues/866) [#772](https://github.com/Jaal-Yantra-Textiles/v2/issues/772) [#641](https://github.com/Jaal-Yantra-Textiles/v2/issues/641)
* **partner:** onboarding selling-mode + commission override wiring ([#860](https://github.com/Jaal-Yantra-Textiles/v2/issues/860)) ([#865](https://github.com/Jaal-Yantra-Textiles/v2/issues/865)) ([29ba7e7](https://github.com/Jaal-Yantra-Textiles/v2/commit/29ba7e71db6e89e07c16244cc3fafa72594abed5)), closes [#859](https://github.com/Jaal-Yantra-Textiles/v2/issues/859) [#336](https://github.com/Jaal-Yantra-Textiles/v2/issues/336) [#859](https://github.com/Jaal-Yantra-Textiles/v2/issues/859)
* **#884:** provider-dispatched custom-domain/DNS across partner+admin API ([18a47d0](https://github.com/Jaal-Yantra-Textiles/v2/commit/18a47d0b8688895560d20fd29d020665cc1fe752)), closes [#884](https://github.com/Jaal-Yantra-Textiles/v2/issues/884)
* raw-material edit form — media add/replace via the create flow's StackedModal ([94fcd9f](https://github.com/Jaal-Yantra-Textiles/v2/commit/94fcd9fc831270bc54eeb6f1f1332861777e3b91))
* **#840:** redesign blog/newsletter email — sleek layout, UTMs, personal note, dual CTAs ([3ed9f65](https://github.com/Jaal-Yantra-Textiles/v2/commit/3ed9f6580695ae212f6ef8d709a2c54c74b1aeb6)), closes [#840](https://github.com/Jaal-Yantra-Textiles/v2/issues/840)
* **#884:** S2 — HostingProvider interface (extract Vercel + add Cloudflare Pages) ([806e89e](https://github.com/Jaal-Yantra-Textiles/v2/commit/806e89e2c9369590f7a0ea4bdfa599a67dde7c76)), closes [#884](https://github.com/Jaal-Yantra-Textiles/v2/issues/884)
* **#888:** S3+S4 — pickup WhatsApp flow + tracking timeline / pickup card / receipt nudge ([#890](https://github.com/Jaal-Yantra-Textiles/v2/issues/890)) ([da589a1](https://github.com/Jaal-Yantra-Textiles/v2/commit/da589a13be8f91e58757acf4790a8f801aaf6934)), closes [#888](https://github.com/Jaal-Yantra-Textiles/v2/issues/888) [#771](https://github.com/Jaal-Yantra-Textiles/v2/issues/771) [#888](https://github.com/Jaal-Yantra-Textiles/v2/issues/888)
* **shiprocket:** schedule carrier pickup for a chosen date on inventory-order shipments ([#873](https://github.com/Jaal-Yantra-Textiles/v2/issues/873)) ([#873](https://github.com/Jaal-Yantra-Textiles/v2/issues/873)) ([33b247d](https://github.com/Jaal-Yantra-Textiles/v2/commit/33b247dc9082723ab0c698b1ef53574a2d7423e6))
* **#838:** Stripe Connect EUR go-live — enablement DP job + prod-safe routing probe ([ae238b1](https://github.com/Jaal-Yantra-Textiles/v2/commit/ae238b17372eb931db9818f1f2ef0ce788290030)), closes [#838](https://github.com/Jaal-Yantra-Textiles/v2/issues/838)
* **#839:** suppress hard-bounced subscribers — Data Plumbing job + send-path skip ([137e652](https://github.com/Jaal-Yantra-Textiles/v2/commit/137e65279b36391f3dc6c326b23413b56a5e1b21)), closes [#839](https://github.com/Jaal-Yantra-Textiles/v2/issues/839)
* **#861:** surface artisan proposal lifecycle in partner product UI ([#878](https://github.com/Jaal-Yantra-Textiles/v2/issues/878)) ([0477b00](https://github.com/Jaal-Yantra-Textiles/v2/commit/0477b003f01d8fc5ca39b7ce6c2b86de7f62e794)), closes [#861](https://github.com/Jaal-Yantra-Textiles/v2/issues/861) [#861](https://github.com/Jaal-Yantra-Textiles/v2/issues/861) [#859](https://github.com/Jaal-Yantra-Textiles/v2/issues/859)
* **#839/#881:** unsubscribe + auto bounce suppression + audience segmentation + multi-account hosting backbone ([#882](https://github.com/Jaal-Yantra-Textiles/v2/issues/882)) ([d59534a](https://github.com/Jaal-Yantra-Textiles/v2/commit/d59534ac6b732c5a8b36ff682b8aa0b449f0f98b)), closes [#839](https://github.com/Jaal-Yantra-Textiles/v2/issues/839) [#881](https://github.com/Jaal-Yantra-Textiles/v2/issues/881) [#839](https://github.com/Jaal-Yantra-Textiles/v2/issues/839) [#881](https://github.com/Jaal-Yantra-Textiles/v2/issues/881)

# [13.46.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.45.0...v13.46.0) (2026-07-03)


### Bug Fixes

* **inventory-orders:** editorder save (drop top-level id) + picker dropdown wheel-scroll in modals ([916ce72](https://github.com/Jaal-Yantra-Textiles/v2/commit/916ce729d38d86a395dccd672334a896c177ceb3))
* **storefront:** make chat input mobile-compliant and stylish ([#834](https://github.com/Jaal-Yantra-Textiles/v2/issues/834)) ([23fb388](https://github.com/Jaal-Yantra-Textiles/v2/commit/23fb3882c3009ff4cf4319e95b3dcf6d163fde55))
* **payments+inventory:** PayU partner creds, order-line drop, Connect gating ([#855](https://github.com/Jaal-Yantra-Textiles/v2/issues/855)) ([788467d](https://github.com/Jaal-Yantra-Textiles/v2/commit/788467d3ecc79dcd642188b4e607de8740d00b43))
* **inventory-orders:** re-project core mirror items on line update (stop drift) ([#857](https://github.com/Jaal-Yantra-Textiles/v2/issues/857)) ([5fbc738](https://github.com/Jaal-Yantra-Textiles/v2/commit/5fbc738da877d6aca1a1b32564bb4131b4bcf2bc)), closes [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342) [#68](https://github.com/Jaal-Yantra-Textiles/v2/issues/68) [#68](https://github.com/Jaal-Yantra-Textiles/v2/issues/68)
* **partner-payments:** rename connect-columns migration (name collision → skipped on prod) ([#854](https://github.com/Jaal-Yantra-Textiles/v2/issues/854)) ([b7927fb](https://github.com/Jaal-Yantra-Textiles/v2/commit/b7927fb5a045a7ba61ea6bc743aad881f167bdfc)), closes [#847](https://github.com/Jaal-Yantra-Textiles/v2/issues/847) [#847](https://github.com/Jaal-Yantra-Textiles/v2/issues/847)
* **inventory-orders:** stop Edit Order Lines wiping all lines on every save ([#856](https://github.com/Jaal-Yantra-Textiles/v2/issues/856)) ([bf88455](https://github.com/Jaal-Yantra-Textiles/v2/commit/bf88455cdd1d6f7525518955d0c7249a17d32a8c)), closes [#855](https://github.com/Jaal-Yantra-Textiles/v2/issues/855) [#855](https://github.com/Jaal-Yantra-Textiles/v2/issues/855)


### Features

* **designs:** [#826](https://github.com/Jaal-Yantra-Textiles/v2/issues/826) collate designs into one order — lifecycle inline (partner + admin) ([#828](https://github.com/Jaal-Yantra-Textiles/v2/issues/828)) ([d8bf7df](https://github.com/Jaal-Yantra-Textiles/v2/commit/d8bf7df7fdd79a9ee0059af2c96c47c3e6312530)), closes [#32](https://github.com/Jaal-Yantra-Textiles/v2/issues/32) [#29](https://github.com/Jaal-Yantra-Textiles/v2/issues/29)
* **raw-material-groups:** additive variant dimensions + member attributes ([#847](https://github.com/Jaal-Yantra-Textiles/v2/issues/847)) ([73be36d](https://github.com/Jaal-Yantra-Textiles/v2/commit/73be36da23046c1652b9a6bfc8bb24e99ae685b7))
* **#826:** collated design-order lifecycle follow-ups + Design Work Orders view ([#837](https://github.com/Jaal-Yantra-Textiles/v2/issues/837)) ([2658a60](https://github.com/Jaal-Yantra-Textiles/v2/commit/2658a609b31a3731e988fbf0c7b97f6ce7548ea7)), closes [#826](https://github.com/Jaal-Yantra-Textiles/v2/issues/826) [#826](https://github.com/Jaal-Yantra-Textiles/v2/issues/826) [#32](https://github.com/Jaal-Yantra-Textiles/v2/issues/32) [#30](https://github.com/Jaal-Yantra-Textiles/v2/issues/30) [#826](https://github.com/Jaal-Yantra-Textiles/v2/issues/826) [#30](https://github.com/Jaal-Yantra-Textiles/v2/issues/30) [#826](https://github.com/Jaal-Yantra-Textiles/v2/issues/826) [#6](https://github.com/Jaal-Yantra-Textiles/v2/issues/6) [#2](https://github.com/Jaal-Yantra-Textiles/v2/issues/2) [#5](https://github.com/Jaal-Yantra-Textiles/v2/issues/5) [#3](https://github.com/Jaal-Yantra-Textiles/v2/issues/3)
* **partner-payments:** Connect webhook dispatch + checkout-routing context fix ([#853](https://github.com/Jaal-Yantra-Textiles/v2/issues/853)) ([06f12c2](https://github.com/Jaal-Yantra-Textiles/v2/commit/06f12c21a21d32bc690a160deeab1755ebdbfdc2))
* **partner-payments:** JYT Stripe Connect onboarding in payment config (Half A) ([#850](https://github.com/Jaal-Yantra-Textiles/v2/issues/850)) ([53bb371](https://github.com/Jaal-Yantra-Textiles/v2/commit/53bb3716316b0e70140d529634db8c967367bc3c))
* **inventory-orders:** mass batches in material-group quick-add ([#848](https://github.com/Jaal-Yantra-Textiles/v2/issues/848)) ([9e1e879](https://github.com/Jaal-Yantra-Textiles/v2/commit/9e1e879d93ed48f0437e33fe919a58647fb7ab92))
* **#817/#829-#832:** Material Groups global specs + order-lines picker UX ([#836](https://github.com/Jaal-Yantra-Textiles/v2/issues/836)) ([8c19108](https://github.com/Jaal-Yantra-Textiles/v2/commit/8c19108afc9398a8b807d7ff3d5246ff3f4107b5)), closes [#817](https://github.com/Jaal-Yantra-Textiles/v2/issues/817) [#829](https://github.com/Jaal-Yantra-Textiles/v2/issues/829) [-#832](https://github.com/-/issues/832) [#829](https://github.com/Jaal-Yantra-Textiles/v2/issues/829) [-#832](https://github.com/-/issues/832) [#830](https://github.com/Jaal-Yantra-Textiles/v2/issues/830) [#831](https://github.com/Jaal-Yantra-Textiles/v2/issues/831) [#832](https://github.com/Jaal-Yantra-Textiles/v2/issues/832) [#830](https://github.com/Jaal-Yantra-Textiles/v2/issues/830) [#831](https://github.com/Jaal-Yantra-Textiles/v2/issues/831) [#832](https://github.com/Jaal-Yantra-Textiles/v2/issues/832) [#829](https://github.com/Jaal-Yantra-Textiles/v2/issues/829) [#831](https://github.com/Jaal-Yantra-Textiles/v2/issues/831) [#829](https://github.com/Jaal-Yantra-Textiles/v2/issues/829) [#831](https://github.com/Jaal-Yantra-Textiles/v2/issues/831) [#832](https://github.com/Jaal-Yantra-Textiles/v2/issues/832) [#829](https://github.com/Jaal-Yantra-Textiles/v2/issues/829) [#832](https://github.com/Jaal-Yantra-Textiles/v2/issues/832) [#829](https://github.com/Jaal-Yantra-Textiles/v2/issues/829) [#832](https://github.com/Jaal-Yantra-Textiles/v2/issues/832)
* **#846:** material-group order-line picker — add-by-group + distinct labels + retitle backfill ([7ab919f](https://github.com/Jaal-Yantra-Textiles/v2/commit/7ab919f8fc0b93e615e71cd94c64e1d25c453a02)), closes [#846](https://github.com/Jaal-Yantra-Textiles/v2/issues/846) [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457)
* **partner-payments:** Stripe Connect checkout routing provider (Half B) ([#851](https://github.com/Jaal-Yantra-Textiles/v2/issues/851)) ([82b905c](https://github.com/Jaal-Yantra-Textiles/v2/commit/82b905c940ca745633c1a16e2b1cb75074f8297a)), closes [#850](https://github.com/Jaal-Yantra-Textiles/v2/issues/850)
* **partner-onboarding:** subscription billing in the onboarding wizard ([#849](https://github.com/Jaal-Yantra-Textiles/v2/issues/849)) ([cbfe371](https://github.com/Jaal-Yantra-Textiles/v2/commit/cbfe371fc9e0d43b02f0ed9e261638d04cf8e7d9))


### BREAKING CHANGES

* **raw-material-groups:** anything:

- `raw_material_group.dimensions` (jsonb): operator-defined extra variant
  axes ({ key, label, values? }[]). Null/empty ⇒ color-only (today).
- `raw_materials.attributes` (jsonb): per-member variant coordinates keyed
  by those dimensions. `color` stays the canonical display/denorm key; the
  color-add route always seeds `attributes.color`.

Hand-written idempotent ALTER migration (both tables already exist on live
DBs — the create-if-not-exists hazard). Validators pass the new fields
through; group create/update spread them, color-add threads attributes.

New axes can be introduced later with no schema change. 4 validator unit
tests.

Co-authored-by: Saransh Sharma <Saransh Sharma>
Co-authored-by: Claude Opus 4.8 (1M context) <noreply@anthropic.com>

# [13.45.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.44.0...v13.45.0) (2026-07-01)


### Bug Fixes

* **781:** admin Delivered posts stock + non-destructive update compensation ([#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778) MEDIUMs) ([#797](https://github.com/Jaal-Yantra-Textiles/v2/issues/797)) ([f20c024](https://github.com/Jaal-Yantra-Textiles/v2/commit/f20c024a38b8ecd3ff100f9861d47e22566061f3)), closes [#781](https://github.com/Jaal-Yantra-Textiles/v2/issues/781) [#786](https://github.com/Jaal-Yantra-Textiles/v2/issues/786) [#772](https://github.com/Jaal-Yantra-Textiles/v2/issues/772) [#777](https://github.com/Jaal-Yantra-Textiles/v2/issues/777)
* **769:** admin media upload corrupts binary images (latin1→utf8) — store base64 ([#789](https://github.com/Jaal-Yantra-Textiles/v2/issues/789)) ([7d881db](https://github.com/Jaal-Yantra-Textiles/v2/commit/7d881db13b200f531b0f64b58a86ec2ae02fc182))
* **782:** apply the configured await timeout to inventory-order async steps (H12) ([#810](https://github.com/Jaal-Yantra-Textiles/v2/issues/810)) ([607d9f7](https://github.com/Jaal-Yantra-Textiles/v2/commit/607d9f78182b43e9c80dc223b0565ddc114aa89e)), closes [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778) [#782](https://github.com/Jaal-Yantra-Textiles/v2/issues/782) [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778)
* **781:** atomic inventory-order create + fix line↔item mis-link (C5, C3) ([#785](https://github.com/Jaal-Yantra-Textiles/v2/issues/785)) ([fa8bf5d](https://github.com/Jaal-Yantra-Textiles/v2/commit/fa8bf5d51e1c74e7e50bc8e2d88eb1bb9d5755cb)), closes [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778)
* **deps): Vercel pnpm lockfile + feat(storefront-chat:** catalog tools ([#744](https://github.com/Jaal-Yantra-Textiles/v2/issues/744)) ([8e2341b](https://github.com/Jaal-Yantra-Textiles/v2/commit/8e2341bcae2bbdb125a321415b06d2a374bfae4e))
* **778:** close IDOR on partner inventory-order mutation routes (C1) ([#779](https://github.com/Jaal-Yantra-Textiles/v2/issues/779)) ([d5dc462](https://github.com/Jaal-Yantra-Textiles/v2/commit/d5dc4627ef4c621d57a128b969af3b9fb6163f9b)), closes [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778) [#773](https://github.com/Jaal-Yantra-Textiles/v2/issues/773)
* **desk+790:** collapse desk empty-state to one container; stock-location dropdown for shipment "ship from" ([#799](https://github.com/Jaal-Yantra-Textiles/v2/issues/799)) ([efa38e4](https://github.com/Jaal-Yantra-Textiles/v2/commit/efa38e42c2982acf4cc07c7f96dc4b0f8ed8a6ba)), closes [#790](https://github.com/Jaal-Yantra-Textiles/v2/issues/790) [#790](https://github.com/Jaal-Yantra-Textiles/v2/issues/790)
* **784:** index + CHECK-constrain inventory-order tables (H-hygiene) ([#811](https://github.com/Jaal-Yantra-Textiles/v2/issues/811)) ([1662267](https://github.com/Jaal-Yantra-Textiles/v2/commit/1662267b91ed2476b1672d1c0bced52146674c6b)), closes [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778) [#782](https://github.com/Jaal-Yantra-Textiles/v2/issues/782) [#784](https://github.com/Jaal-Yantra-Textiles/v2/issues/784) [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778)
* **784:** inventory-order API correctness — proper error codes & shapes (H10) ([#809](https://github.com/Jaal-Yantra-Textiles/v2/issues/809)) ([ec46286](https://github.com/Jaal-Yantra-Textiles/v2/commit/ec46286ba32152b3d79665b78cf91ef544033bb3)), closes [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778) [#784](https://github.com/Jaal-Yantra-Textiles/v2/issues/784) [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778)
* **783:** inventory-order currency + per-unit price semantics (H9) ([#813](https://github.com/Jaal-Yantra-Textiles/v2/issues/813)) ([370be80](https://github.com/Jaal-Yantra-Textiles/v2/commit/370be80fa54fbeb2a1a88ce45b2f797788578711)), closes [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778) [#783](https://github.com/Jaal-Yantra-Textiles/v2/issues/783) [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778)
* **whatsapp:** log Meta error code/title/message on failed delivery webhooks ([#800](https://github.com/Jaal-Yantra-Textiles/v2/issues/800)) ([a8487de](https://github.com/Jaal-Yantra-Textiles/v2/commit/a8487de261f3c96fb73901ca3d49ee59e3bd9a18))
* **781:** make inventory-order delete safe + clean up all links (H11) ([#787](https://github.com/Jaal-Yantra-Textiles/v2/issues/787)) ([526f917](https://github.com/Jaal-Yantra-Textiles/v2/commit/526f917a8290f869905063b2f12eb2d99442469f)), closes [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778)
* **storefront:** make the /chat message list scrollable under Lenis ([#763](https://github.com/Jaal-Yantra-Textiles/v2/issues/763)) ([c55c2d3](https://github.com/Jaal-Yantra-Textiles/v2/commit/c55c2d345bc2d4bb3f5947e68597ba33eec45020))
* **workflows:** make the 10s step/fetch timeouts env-configurable ([#742](https://github.com/Jaal-Yantra-Textiles/v2/issues/742)) ([#765](https://github.com/Jaal-Yantra-Textiles/v2/issues/765)) ([0651994](https://github.com/Jaal-Yantra-Textiles/v2/commit/0651994a9a79e11eb306462bb8d05fc219760506))
* **inventory-orders:** partner-side security hardening ([#780](https://github.com/Jaal-Yantra-Textiles/v2/issues/780)) ([#818](https://github.com/Jaal-Yantra-Textiles/v2/issues/818)) ([f05ef4d](https://github.com/Jaal-Yantra-Textiles/v2/commit/f05ef4d2d6140870f51364eaf7814c5c842e3e8d)), closes [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778) [#779](https://github.com/Jaal-Yantra-Textiles/v2/issues/779)
* **790:** register partner auth for ready-for-delivery + shipment routes ([#803](https://github.com/Jaal-Yantra-Textiles/v2/issues/803)) ([4e162da](https://github.com/Jaal-Yantra-Textiles/v2/commit/4e162da740f6533bd0939c228e2ceb8e39823ece)), closes [#790](https://github.com/Jaal-Yantra-Textiles/v2/issues/790)
* **790:** require completion before "Ready for Delivery" (block Processing) ([#804](https://github.com/Jaal-Yantra-Textiles/v2/issues/804)) ([5540823](https://github.com/Jaal-Yantra-Textiles/v2/commit/55408238fb4ef82bf9b4bc96e44bf1418e5d6a73))
* **media:** restore q search + expose multi-select file_type filter in admin ([d218fcf](https://github.com/Jaal-Yantra-Textiles/v2/commit/d218fcf0b5ab287f6e9229ff3170b9174eca83fb))
* **store-mcp:** restore storefront AI chat broken by @ai-sdk/openai developer-role ([#752](https://github.com/Jaal-Yantra-Textiles/v2/issues/752)) ([281d55c](https://github.com/Jaal-Yantra-Textiles/v2/commit/281d55c6dbd08e40f7043ab8ae698acc0dec8f87))
* **769:** route inventory image-extraction through the role-based AI providers ([#774](https://github.com/Jaal-Yantra-Textiles/v2/issues/774)) ([2f6e131](https://github.com/Jaal-Yantra-Textiles/v2/commit/2f6e131e8740f09d5b94ad6eb74fffcd356cdace)), closes [#769](https://github.com/Jaal-Yantra-Textiles/v2/issues/769) [#772](https://github.com/Jaal-Yantra-Textiles/v2/issues/772) [#769](https://github.com/Jaal-Yantra-Textiles/v2/issues/769) [#773](https://github.com/Jaal-Yantra-Textiles/v2/issues/773)
* **ci:** scope analytics deploy install to avoid isolated-vm build ([#746](https://github.com/Jaal-Yantra-Textiles/v2/issues/746)) ([d7c0a0e](https://github.com/Jaal-Yantra-Textiles/v2/commit/d7c0a0eccc0f560702f5f7754a34d749c5639dae))
* **783:** single source of truth for inventory-order partner status (H3) ([#814](https://github.com/Jaal-Yantra-Textiles/v2/issues/814)) ([06e8eb4](https://github.com/Jaal-Yantra-Textiles/v2/commit/06e8eb48c2d7b96187ea813262c9617e0888beee)), closes [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778) [#783](https://github.com/Jaal-Yantra-Textiles/v2/issues/783) [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778)
* **media:** stop double-encoding multipart upload bodies (HTML 400) ([55aa956](https://github.com/Jaal-Yantra-Textiles/v2/commit/55aa956fcf66fdd088d6851a5d13e36e2869337b)), closes [#805](https://github.com/Jaal-Yantra-Textiles/v2/issues/805)
* **783:** sync "Partial" status across constants/validators/admin filter (H8) ([#807](https://github.com/Jaal-Yantra-Textiles/v2/issues/807)) ([5883be3](https://github.com/Jaal-Yantra-Textiles/v2/commit/5883be39b8ee13ab56670cefb7c54e30fa8e350e)), closes [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778)
* unbreak deploys — Vercel pnpm lockfile + admin production-run-totals import ([#745](https://github.com/Jaal-Yantra-Textiles/v2/issues/745)) ([37fee5c](https://github.com/Jaal-Yantra-Textiles/v2/commit/37fee5ca436406eebae81646d617a67bed6fe21f)), closes [#744](https://github.com/Jaal-Yantra-Textiles/v2/issues/744)


### Features

* **admin:** [#817](https://github.com/Jaal-Yantra-Textiles/v2/issues/817) material-groups UI polish — DataTable, section layout, add-color ([#827](https://github.com/Jaal-Yantra-Textiles/v2/issues/827)) ([5af651d](https://github.com/Jaal-Yantra-Textiles/v2/commit/5af651d578b2d07e5e4cdee938c8595761bb340a))
* **inventory-orders:** admin list polish — recent-first, sorting, filter cleanup ([#784](https://github.com/Jaal-Yantra-Textiles/v2/issues/784)) ([#819](https://github.com/Jaal-Yantra-Textiles/v2/issues/819)) ([a98f430](https://github.com/Jaal-Yantra-Textiles/v2/commit/a98f43096cc95468cc327d9b4a8d9d2558f34255))
* **admin:** AI platform role picker for ai_generate / ai_extract flow ops ([#759](https://github.com/Jaal-Yantra-Textiles/v2/issues/759)) ([9ab68b8](https://github.com/Jaal-Yantra-Textiles/v2/commit/9ab68b8a8a8fc3f8747dba573a06bf0a64fae132))
* **visual-flows:** ai_generate operation — call External Platforms by role ([#757](https://github.com/Jaal-Yantra-Textiles/v2/issues/757)) ([5d87d93](https://github.com/Jaal-Yantra-Textiles/v2/commit/5d87d93edfeda817df84a82459d818d6ca6c9885)), closes [#753](https://github.com/Jaal-Yantra-Textiles/v2/issues/753) [#752](https://github.com/Jaal-Yantra-Textiles/v2/issues/752) [#755](https://github.com/Jaal-Yantra-Textiles/v2/issues/755)
* **ops:** AI-platform coverage audit Data Plumbing job ([#756](https://github.com/Jaal-Yantra-Textiles/v2/issues/756)) ([#766](https://github.com/Jaal-Yantra-Textiles/v2/issues/766)) ([2e18084](https://github.com/Jaal-Yantra-Textiles/v2/commit/2e18084dc3ae2c9d84c98459654a0c8e0dd6fde5)), closes [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457) [#753](https://github.com/Jaal-Yantra-Textiles/v2/issues/753)
* **771:** author inventory-order status WhatsApp flow + data-plumbing installer ([#788](https://github.com/Jaal-Yantra-Textiles/v2/issues/788)) ([6a2b883](https://github.com/Jaal-Yantra-Textiles/v2/commit/6a2b883b87e5e135ef957801186e63f6824fb097)), closes [#776](https://github.com/Jaal-Yantra-Textiles/v2/issues/776) [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457)
* **781:** cancel inventory order with stock reversal + cleanup (C2, C4) ([#786](https://github.com/Jaal-Yantra-Textiles/v2/issues/786)) ([b1a47a0](https://github.com/Jaal-Yantra-Textiles/v2/commit/b1a47a0f5f1ebabcd8f48414ba7db5f813a948c0)), closes [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778) [#771](https://github.com/Jaal-Yantra-Textiles/v2/issues/771) [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778)
* **store-mcp:** cart→checkout write tools, store-first discovery, PayU INR payments ([#747](https://github.com/Jaal-Yantra-Textiles/v2/issues/747)) ([6659946](https://github.com/Jaal-Yantra-Textiles/v2/commit/665994629847225cb5033c7b5ebe414dc94ab72e))
* **admin,partner-ui:** click-to-expand raw-material thumbnails ([#735](https://github.com/Jaal-Yantra-Textiles/v2/issues/735)) ([#767](https://github.com/Jaal-Yantra-Textiles/v2/issues/767)) ([3f4cc6d](https://github.com/Jaal-Yantra-Textiles/v2/commit/3f4cc6d436b6b2e7d9ee37ea8ff0bb844cb38c5b))
* **store-mcp:** emit [ai-usage] telemetry from the storefront chat route ([#761](https://github.com/Jaal-Yantra-Textiles/v2/issues/761)) ([16078e7](https://github.com/Jaal-Yantra-Textiles/v2/commit/16078e70ce08547a07abcc36340e0cf545ab3853))
* **771:** emit inventory-order status-changed event for visual flows ([#776](https://github.com/Jaal-Yantra-Textiles/v2/issues/776)) ([2545dee](https://github.com/Jaal-Yantra-Textiles/v2/commit/2545deec164a7a72be6c235cc3c3e8234bbea0fd)), closes [#771](https://github.com/Jaal-Yantra-Textiles/v2/issues/771) [#773](https://github.com/Jaal-Yantra-Textiles/v2/issues/773)
* **782:** inventory-order activity/timeline log (H4) ([#812](https://github.com/Jaal-Yantra-Textiles/v2/issues/812)) ([bafd284](https://github.com/Jaal-Yantra-Textiles/v2/commit/bafd284092b075120032d65af59a3c102c00a680)), closes [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778) [#782](https://github.com/Jaal-Yantra-Textiles/v2/issues/782) [#784](https://github.com/Jaal-Yantra-Textiles/v2/issues/784) [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778) [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778) [#776](https://github.com/Jaal-Yantra-Textiles/v2/issues/776) [#782](https://github.com/Jaal-Yantra-Textiles/v2/issues/782) [#782](https://github.com/Jaal-Yantra-Textiles/v2/issues/782) [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778)
* **790:** inventory-order shipping — Ready for Delivery status + shipment endpoints + admin UI ([#798](https://github.com/Jaal-Yantra-Textiles/v2/issues/798)) ([d3d37b5](https://github.com/Jaal-Yantra-Textiles/v2/commit/d3d37b5b97f979254307863e712b7c7bf7a700b6)), closes [#790](https://github.com/Jaal-Yantra-Textiles/v2/issues/790) [#788](https://github.com/Jaal-Yantra-Textiles/v2/issues/788) [#790](https://github.com/Jaal-Yantra-Textiles/v2/issues/790) [#790](https://github.com/Jaal-Yantra-Textiles/v2/issues/790) [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778) [#776](https://github.com/Jaal-Yantra-Textiles/v2/issues/776) [#776](https://github.com/Jaal-Yantra-Textiles/v2/issues/776)
* **etsy:** medusa-plugin-etsy-sync workspace plugin (OAuth2 PKCE + product sync) ([#795](https://github.com/Jaal-Yantra-Textiles/v2/issues/795)) ([3c1a726](https://github.com/Jaal-Yantra-Textiles/v2/commit/3c1a7265331a2e2d2ead14faf5670cf39408c015))
* **visual-flows:** migrate legacy ai_extract to platform resolution ([#758](https://github.com/Jaal-Yantra-Textiles/v2/issues/758)) ([dc0e7b7](https://github.com/Jaal-Yantra-Textiles/v2/commit/dc0e7b740f6693124c0138dc5f3b964b573ee68a)), closes [#753](https://github.com/Jaal-Yantra-Textiles/v2/issues/753) [#752](https://github.com/Jaal-Yantra-Textiles/v2/issues/752) [#755](https://github.com/Jaal-Yantra-Textiles/v2/issues/755)
* **storefront:** move concierge chat to a dedicated /chat route + floating launcher ([#762](https://github.com/Jaal-Yantra-Textiles/v2/issues/762)) ([12ec89a](https://github.com/Jaal-Yantra-Textiles/v2/commit/12ec89a09dd306c5c9cc94512ad1dc746a4fc01c))
* **770:** nest the Import-From-Image route under Inventory ([#775](https://github.com/Jaal-Yantra-Textiles/v2/issues/775)) ([98ffb3f](https://github.com/Jaal-Yantra-Textiles/v2/commit/98ffb3f3c5b293fb254864431dbcb3594a157999)), closes [#770](https://github.com/Jaal-Yantra-Textiles/v2/issues/770) [#770](https://github.com/Jaal-Yantra-Textiles/v2/issues/770) [#773](https://github.com/Jaal-Yantra-Textiles/v2/issues/773)
* **772:** optional Shiprocket shipment on partner inventory-order completion ([#777](https://github.com/Jaal-Yantra-Textiles/v2/issues/777)) ([d978904](https://github.com/Jaal-Yantra-Textiles/v2/commit/d9789040bbc8510418909b3d241573400598663e)), closes [#772](https://github.com/Jaal-Yantra-Textiles/v2/issues/772) [#773](https://github.com/Jaal-Yantra-Textiles/v2/issues/773)
* **782:** overdue inventory-order reminders (H5) ([#815](https://github.com/Jaal-Yantra-Textiles/v2/issues/815)) ([c6120fd](https://github.com/Jaal-Yantra-Textiles/v2/commit/c6120fdae1f0f046ca2e581dbbc59579bb73d509)), closes [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778) [#778-H4](https://github.com/Jaal-Yantra-Textiles/v2/issues/778-H4) [#782](https://github.com/Jaal-Yantra-Textiles/v2/issues/782) [#778](https://github.com/Jaal-Yantra-Textiles/v2/issues/778)
* **790:** partner-ui Mark Ready for Delivery + Create shipment actions ([#802](https://github.com/Jaal-Yantra-Textiles/v2/issues/802)) ([c61ba16](https://github.com/Jaal-Yantra-Textiles/v2/commit/c61ba16932452c3174070a887bd21dbc4197eb90)), closes [#798](https://github.com/Jaal-Yantra-Textiles/v2/issues/798) [#790](https://github.com/Jaal-Yantra-Textiles/v2/issues/790)
* **store-mcp:** PayU webhook re-verification + prod write enablement ([#748](https://github.com/Jaal-Yantra-Textiles/v2/issues/748)) ([3cdee97](https://github.com/Jaal-Yantra-Textiles/v2/commit/3cdee9777e610d34354aa3e25491904f24684734))
* **whatsapp:** persist WhatsApp delivery-failure reason + show it in the messaging UI ([#801](https://github.com/Jaal-Yantra-Textiles/v2/issues/801)) ([d0e341d](https://github.com/Jaal-Yantra-Textiles/v2/commit/d0e341da529d3a33d9159daef1c56c57ecc61862)), closes [#800](https://github.com/Jaal-Yantra-Textiles/v2/issues/800)
* **771:** push WhatsApp templates to Meta from Data Plumbing (sync-whatsapp-templates) ([#793](https://github.com/Jaal-Yantra-Textiles/v2/issues/793)) ([7d3bbd7](https://github.com/Jaal-Yantra-Textiles/v2/commit/7d3bbd76d359c2a773a92af5b1e5c49fb33faa52))
* **store-mcp:** read-only Store API MCP server + Medusa 2.17.1 ([#743](https://github.com/Jaal-Yantra-Textiles/v2/issues/743)) ([a31f830](https://github.com/Jaal-Yantra-Textiles/v2/commit/a31f830ad2d2d357fe65f6cd4fafbd15774948aa))
* **771:** register jyt_inventory_order_status_v1 WhatsApp template for Meta approval ([#792](https://github.com/Jaal-Yantra-Textiles/v2/issues/792)) ([4162bd0](https://github.com/Jaal-Yantra-Textiles/v2/commit/4162bd0a8678ffee18d2f46f0f99a54040549dff)), closes [#788](https://github.com/Jaal-Yantra-Textiles/v2/issues/788)
* **ai:** route all AI features through configured platforms + usage logging ([#754](https://github.com/Jaal-Yantra-Textiles/v2/issues/754)) ([d08eabb](https://github.com/Jaal-Yantra-Textiles/v2/commit/d08eabbe5ecceafad51e1c803e4e6be57cbf3218)), closes [#753](https://github.com/Jaal-Yantra-Textiles/v2/issues/753)
* **raw-material:** S1 — raw_material_group parent + nullable group_id ([#817](https://github.com/Jaal-Yantra-Textiles/v2/issues/817)) ([#821](https://github.com/Jaal-Yantra-Textiles/v2/issues/821)) ([f49f8c9](https://github.com/Jaal-Yantra-Textiles/v2/commit/f49f8c986559dba74b680945eec6088da4eb48c0))
* **inventory-orders:** S2 — denormalize color identity onto order lines ([#817](https://github.com/Jaal-Yantra-Textiles/v2/issues/817)) ([#822](https://github.com/Jaal-Yantra-Textiles/v2/issues/822)) ([b512c44](https://github.com/Jaal-Yantra-Textiles/v2/commit/b512c44e06139e9abd0fc0bc46f3610e76b6fa77)), closes [#784](https://github.com/Jaal-Yantra-Textiles/v2/issues/784)
* **raw-material:** S3 — group ordering (order a material in multiple colors) ([#817](https://github.com/Jaal-Yantra-Textiles/v2/issues/817)) ([#823](https://github.com/Jaal-Yantra-Textiles/v2/issues/823)) ([bb6b922](https://github.com/Jaal-Yantra-Textiles/v2/commit/bb6b922cf91ba5c1ed97ada78c033acaa43d4525))
* **designs:** S4 — pin a raw_material_group to a design ([#817](https://github.com/Jaal-Yantra-Textiles/v2/issues/817)) ([#824](https://github.com/Jaal-Yantra-Textiles/v2/issues/824)) ([0127665](https://github.com/Jaal-Yantra-Textiles/v2/commit/0127665cf103c5c786f6624175449cae71baad0c))
* **store-mcp:** Stripe hosted checkout (non-INR) + UPI QR + customer onboarding ([#749](https://github.com/Jaal-Yantra-Textiles/v2/issues/749)) ([5171405](https://github.com/Jaal-Yantra-Textiles/v2/commit/5171405f0d1269033462ad015cd44dbd6d3f4d54))
* **media:** support multi-value file_type filter on GET /admin/medias ([5e4e667](https://github.com/Jaal-Yantra-Textiles/v2/commit/5e4e667d7846e9e13f2b6a759d269c5af37fc7a0))
* **ai:** unified role→platform resolver, usage logging, and category sweep ([#753](https://github.com/Jaal-Yantra-Textiles/v2/issues/753)) ([62668ce](https://github.com/Jaal-Yantra-Textiles/v2/commit/62668ce8900a2babca91fbed5a346b2ebc095b37))


### BREAKING CHANGES

* medusa build's admin/frontend compile on the AWS backend deploy.

Verified: frozen install passes; medusa build exit 0 (backend + frontend); all
PR checks green.

# [13.44.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.43.0...v13.44.0) (2026-06-24)


### Bug Fixes

* **storefront:** cicilabel.com SEO audit — canonical/apex, favicon, title, H2s ([#734](https://github.com/Jaal-Yantra-Textiles/v2/issues/734)) ([#738](https://github.com/Jaal-Yantra-Textiles/v2/issues/738)) ([1d985d0](https://github.com/Jaal-Yantra-Textiles/v2/commit/1d985d0f08012fc2ebc33de133ed8198c1503cd2)), closes [#1](https://github.com/Jaal-Yantra-Textiles/v2/issues/1) [#2](https://github.com/Jaal-Yantra-Textiles/v2/issues/2) [#4](https://github.com/Jaal-Yantra-Textiles/v2/issues/4) [#5](https://github.com/Jaal-Yantra-Textiles/v2/issues/5) [#3](https://github.com/Jaal-Yantra-Textiles/v2/issues/3)
* **visual-editor:** page_type-aware preview URLs for blog/newsletter pages ([#717](https://github.com/Jaal-Yantra-Textiles/v2/issues/717)) ([8d0e239](https://github.com/Jaal-Yantra-Textiles/v2/commit/8d0e2399bf304c4e18858d01658d0bd6d3956ca2))
* **#486:** partner orders list honors all filters + sort ([#710](https://github.com/Jaal-Yantra-Textiles/v2/issues/710)) ([c05e9dd](https://github.com/Jaal-Yantra-Textiles/v2/commit/c05e9dd71e2d2f05bcfcb071367a4c328877ef21)), closes [#486](https://github.com/Jaal-Yantra-Textiles/v2/issues/486)
* **whatsapp:** point draft-product confirmation links to partner portal ([#707](https://github.com/Jaal-Yantra-Textiles/v2/issues/707)) ([#712](https://github.com/Jaal-Yantra-Textiles/v2/issues/712)) ([c64efdb](https://github.com/Jaal-Yantra-Textiles/v2/commit/c64efdb461318b0d25f07ef22b7bbdc5e2c2c019))
* **designs:** re-apply 6 design-brief columns that never landed on prod ([#736](https://github.com/Jaal-Yantra-Textiles/v2/issues/736)) ([ccf40ce](https://github.com/Jaal-Yantra-Textiles/v2/commit/ccf40ce6f8333bc2601872616b8ef4e154e7fcac)), closes [#722](https://github.com/Jaal-Yantra-Textiles/v2/issues/722)
* **#704:** surface real cause on failed outbound fetches ([#706](https://github.com/Jaal-Yantra-Textiles/v2/issues/706)) ([3034b0d](https://github.com/Jaal-Yantra-Textiles/v2/commit/3034b0d1e68b1f0df0663816dd45897027e9e535)), closes [#704](https://github.com/Jaal-Yantra-Textiles/v2/issues/704) [#702](https://github.com/Jaal-Yantra-Textiles/v2/issues/702)
* **partner-ui:** unwrap { files: [...] } media shape for raw-material thumbnails ([#733](https://github.com/Jaal-Yantra-Textiles/v2/issues/733)) ([2b39b07](https://github.com/Jaal-Yantra-Textiles/v2/commit/2b39b072ac5052d7b1e462bf14f8c559a1edc4c5)), closes [#731](https://github.com/Jaal-Yantra-Textiles/v2/issues/731) [#728](https://github.com/Jaal-Yantra-Textiles/v2/issues/728) [#731](https://github.com/Jaal-Yantra-Textiles/v2/issues/731) [#730](https://github.com/Jaal-Yantra-Textiles/v2/issues/730)
* **#697:** widen consumption_log unit_of_measure check constraint ([#722](https://github.com/Jaal-Yantra-Textiles/v2/issues/722)) ([1a29d74](https://github.com/Jaal-Yantra-Textiles/v2/commit/1a29d7463605498a3fd30f623a15d49ecb4c99a9)), closes [#697](https://github.com/Jaal-Yantra-Textiles/v2/issues/697) [#697](https://github.com/Jaal-Yantra-Textiles/v2/issues/697) [#711](https://github.com/Jaal-Yantra-Textiles/v2/issues/711) [#711](https://github.com/Jaal-Yantra-Textiles/v2/issues/711)
* **consumption_log:** widen consumption_type check constraint on prod ([#697](https://github.com/Jaal-Yantra-Textiles/v2/issues/697)) ([#711](https://github.com/Jaal-Yantra-Textiles/v2/issues/711)) ([7e3ca5c](https://github.com/Jaal-Yantra-Textiles/v2/commit/7e3ca5c5e91e53206508c22ebfe855f8e4315d34))


### Features

* **admin:** [#699](https://github.com/Jaal-Yantra-Textiles/v2/issues/699) surface all AI resolver roles + custom free-form role in creator ([#700](https://github.com/Jaal-Yantra-Textiles/v2/issues/700)) ([179a4a5](https://github.com/Jaal-Yantra-Textiles/v2/commit/179a4a5ab26672d116392125fc8275ebdaf3e5cb)), closes [#589](https://github.com/Jaal-Yantra-Textiles/v2/issues/589) [#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659)
* **#450:** add re-engagement email templates + feedback-reminder job ([#715](https://github.com/Jaal-Yantra-Textiles/v2/issues/715)) ([179b480](https://github.com/Jaal-Yantra-Textiles/v2/commit/179b4805d7bbc85e8bfcc446c803d8e29947436b)), closes [#450](https://github.com/Jaal-Yantra-Textiles/v2/issues/450) [#450](https://github.com/Jaal-Yantra-Textiles/v2/issues/450)
* **#460:** email-driven lead capture + follow-up nudge (slice 1) ([#725](https://github.com/Jaal-Yantra-Textiles/v2/issues/725)) ([4628ec1](https://github.com/Jaal-Yantra-Textiles/v2/commit/4628ec16e0c04109f5aeb2d2d0acf209a00ce947)), closes [#460](https://github.com/Jaal-Yantra-Textiles/v2/issues/460) [#460](https://github.com/Jaal-Yantra-Textiles/v2/issues/460)
* **#457:** expose email-template seeds via Data Plumbing maintenance jobs ([#719](https://github.com/Jaal-Yantra-Textiles/v2/issues/719)) ([14df3ee](https://github.com/Jaal-Yantra-Textiles/v2/commit/14df3eee0bb1247f42d42e5bca7ec86bfaa175cc)), closes [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457) [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457)
* **#729:** expose product→design v2 production story on the store API ([#732](https://github.com/Jaal-Yantra-Textiles/v2/issues/732)) ([fcd7fee](https://github.com/Jaal-Yantra-Textiles/v2/commit/fcd7fee82a20d1abbda99c0a9e93c04eee70e37f)), closes [#729](https://github.com/Jaal-Yantra-Textiles/v2/issues/729) [#729](https://github.com/Jaal-Yantra-Textiles/v2/issues/729) [#729](https://github.com/Jaal-Yantra-Textiles/v2/issues/729)
* **#730:** manual photo→raw-material binding tool in media gallery ([#737](https://github.com/Jaal-Yantra-Textiles/v2/issues/737)) ([25eb711](https://github.com/Jaal-Yantra-Textiles/v2/commit/25eb711c7d6ad5143a2cb427081db53f4cd8971c)), closes [#730](https://github.com/Jaal-Yantra-Textiles/v2/issues/730) [#728](https://github.com/Jaal-Yantra-Textiles/v2/issues/728) [#728](https://github.com/Jaal-Yantra-Textiles/v2/issues/728) [#731](https://github.com/Jaal-Yantra-Textiles/v2/issues/731) [#733](https://github.com/Jaal-Yantra-Textiles/v2/issues/733)
* **raw-materials:** mirror raw-material media onto inventory_item.thumbnail ([#739](https://github.com/Jaal-Yantra-Textiles/v2/issues/739)) ([197a258](https://github.com/Jaal-Yantra-Textiles/v2/commit/197a258d14c2e3b3d64474f23dfb4b8fd0afc918)), closes [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457)
* **#648:** partner onboarding questionnaire wizard — slice 1 ([#727](https://github.com/Jaal-Yantra-Textiles/v2/issues/727)) ([508fc34](https://github.com/Jaal-Yantra-Textiles/v2/commit/508fc34378c1ddeb61faaadc1ae9014ce422828e)), closes [#648](https://github.com/Jaal-Yantra-Textiles/v2/issues/648)
* **#452:** playful artwork-rating on post-delivery feedback page ([#716](https://github.com/Jaal-Yantra-Textiles/v2/issues/716)) ([94cf7ee](https://github.com/Jaal-Yantra-Textiles/v2/commit/94cf7ee92bb3fcee5612a2bec14df7bd0884ecfb)), closes [#452](https://github.com/Jaal-Yantra-Textiles/v2/issues/452)
* **#729:** render production story on storefront product page ([#741](https://github.com/Jaal-Yantra-Textiles/v2/issues/741)) ([d6511c8](https://github.com/Jaal-Yantra-Textiles/v2/commit/d6511c88f94ad460c3712da1507919bdc4f18f54)), closes [#729](https://github.com/Jaal-Yantra-Textiles/v2/issues/729) [#729](https://github.com/Jaal-Yantra-Textiles/v2/issues/729) [#732](https://github.com/Jaal-Yantra-Textiles/v2/issues/732) [#729](https://github.com/Jaal-Yantra-Textiles/v2/issues/729) [#729](https://github.com/Jaal-Yantra-Textiles/v2/issues/729)
* **designs:** show raw-material photo when linking inventory to a design ([#728](https://github.com/Jaal-Yantra-Textiles/v2/issues/728)) ([#731](https://github.com/Jaal-Yantra-Textiles/v2/issues/731)) ([2a0cb49](https://github.com/Jaal-Yantra-Textiles/v2/commit/2a0cb4942ca1347095347fcf31c00dc7459d647a))
* **feedback:** source [#452](https://github.com/Jaal-Yantra-Textiles/v2/issues/452) artwork from the media randomiser, not a curated album ([#720](https://github.com/Jaal-Yantra-Textiles/v2/issues/720)) ([7b1eea0](https://github.com/Jaal-Yantra-Textiles/v2/commit/7b1eea0cd5af8cf8b64f35c36e1561c2467bd29a))
* **#730:** sync inventory_item.thumbnail when binding a photo to a raw material ([#740](https://github.com/Jaal-Yantra-Textiles/v2/issues/740)) ([864e03c](https://github.com/Jaal-Yantra-Textiles/v2/commit/864e03c4ff15ea0cb75315f8b4cb9695b9b1b8f1)), closes [#730](https://github.com/Jaal-Yantra-Textiles/v2/issues/730) [#737](https://github.com/Jaal-Yantra-Textiles/v2/issues/737) [#739](https://github.com/Jaal-Yantra-Textiles/v2/issues/739) [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457)
* **#450:** wire win-back re-engagement email trigger ([#721](https://github.com/Jaal-Yantra-Textiles/v2/issues/721)) ([e232b02](https://github.com/Jaal-Yantra-Textiles/v2/commit/e232b022231cbd7ad5e3509ee9bc45c1d7021aaf)), closes [#450](https://github.com/Jaal-Yantra-Textiles/v2/issues/450) [#715](https://github.com/Jaal-Yantra-Textiles/v2/issues/715) [#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659)

# [13.43.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.42.0...v13.43.0) (2026-06-24)


### Features

* **ops:** [#697](https://github.com/Jaal-Yantra-Textiles/v2/issues/697) backfill finished-run energy & labor consumption logs ([#698](https://github.com/Jaal-Yantra-Textiles/v2/issues/698)) ([22ca725](https://github.com/Jaal-Yantra-Textiles/v2/commit/22ca725d9c9e78649f3a5b104128f40bf2274c61)), closes [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457)

# [13.42.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.41.0...v13.42.0) (2026-06-23)


### Bug Fixes

* **shiprocket:** accept SHIPROCKET_API_PASSWORD env fallback ([#642](https://github.com/Jaal-Yantra-Textiles/v2/issues/642)) ([#644](https://github.com/Jaal-Yantra-Textiles/v2/issues/644)) ([88135b7](https://github.com/Jaal-Yantra-Textiles/v2/commit/88135b78c72f789411f34fe77530887e6dd084a9))
* **partner:** rename tax_id migration to break name collision with designs ([#661](https://github.com/Jaal-Yantra-Textiles/v2/issues/661)) ([231d3e9](https://github.com/Jaal-Yantra-Textiles/v2/commit/231d3e9c39201a41df688afcaf7da518154e8688)), closes [#348](https://github.com/Jaal-Yantra-Textiles/v2/issues/348) [#652](https://github.com/Jaal-Yantra-Textiles/v2/issues/652) [#604](https://github.com/Jaal-Yantra-Textiles/v2/issues/604) [#653](https://github.com/Jaal-Yantra-Textiles/v2/issues/653) [#348](https://github.com/Jaal-Yantra-Textiles/v2/issues/348)
* **#638:** resolve Shiprocket pickup from registered locations + clean error ([#640](https://github.com/Jaal-Yantra-Textiles/v2/issues/640)) ([25e2317](https://github.com/Jaal-Yantra-Textiles/v2/commit/25e2317b021539bf28dabc77ca6cfc4bc5a55697))
* **#659:** show the Write-with-AI toolbar button in the blog/regular block editors ([#694](https://github.com/Jaal-Yantra-Textiles/v2/issues/694)) ([de060f4](https://github.com/Jaal-Yantra-Textiles/v2/commit/de060f4359fbeb2bbc8f7f85c8d7bcd1c2c7f711)), closes [#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659)
* **#664:** upsert Person on order.placed so manual orders get scored ([#670](https://github.com/Jaal-Yantra-Textiles/v2/issues/670)) ([7378b41](https://github.com/Jaal-Yantra-Textiles/v2/commit/7378b414c2cfafb8aea3955974725e3545056697)), closes [#664](https://github.com/Jaal-Yantra-Textiles/v2/issues/664) [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457)


### Features

* **marketing:** [#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659) slice-3 PR-3c read routes — GET /admin/marketing/snapshots + /headline ([#678](https://github.com/Jaal-Yantra-Textiles/v2/issues/678)) ([2c03ae2](https://github.com/Jaal-Yantra-Textiles/v2/commit/2c03ae2704beb02bb308dd33e764d8b433335be3)), closes [cache.ts/#677](https://github.com/Jaal-Yantra-Textiles/v2/issues/677)
* **marketing:** admin ideas-log read route + roll-up ([#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659) slice 2 · PR-5) ([#675](https://github.com/Jaal-Yantra-Textiles/v2/issues/675)) ([5c438ac](https://github.com/Jaal-Yantra-Textiles/v2/commit/5c438ac790f676fbed14f6f1699ab052b864ef71))
* **#659:** context-aware Write-with-AI (improve/expand existing content) ([#696](https://github.com/Jaal-Yantra-Textiles/v2/issues/696)) ([9d61fc6](https://github.com/Jaal-Yantra-Textiles/v2/commit/9d61fc6d34545dfb1fccf3646ed1ef7ab8ea9500)), closes [#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659)
* **shiprocket:** courier selection before label generation ([#641](https://github.com/Jaal-Yantra-Textiles/v2/issues/641)) ([#645](https://github.com/Jaal-Yantra-Textiles/v2/issues/645)) ([6ef5a60](https://github.com/Jaal-Yantra-Textiles/v2/commit/6ef5a601e81cc403e4736cb5878f777c920539bb))
* **#659:** daily ideas-email visual flow + install-from-console job ([#686](https://github.com/Jaal-Yantra-Textiles/v2/issues/686)) ([8f17779](https://github.com/Jaal-Yantra-Textiles/v2/commit/8f177791ffa4727a18984338a4f81840829af0f6)), closes [#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659) [#684](https://github.com/Jaal-Yantra-Textiles/v2/issues/684) [#685](https://github.com/Jaal-Yantra-Textiles/v2/issues/685)
* **#604:** design-brief admin CRUD API routes (slice B) ([#657](https://github.com/Jaal-Yantra-Textiles/v2/issues/657)) ([f794528](https://github.com/Jaal-Yantra-Textiles/v2/commit/f79452839f3ddcc1e3f0868c02d1849bbf7bf8fd)), closes [#604](https://github.com/Jaal-Yantra-Textiles/v2/issues/604)
* **#604:** design-brief model fields + migration (slice A) ([#653](https://github.com/Jaal-Yantra-Textiles/v2/issues/653)) ([561b8c3](https://github.com/Jaal-Yantra-Textiles/v2/commit/561b8c36ba297dac9c9d64d14b038b07c2512539)), closes [#604](https://github.com/Jaal-Yantra-Textiles/v2/issues/604) [#604](https://github.com/Jaal-Yantra-Textiles/v2/issues/604)
* **marketing:** ideas-email hallucination guard lib + prompt lib ([#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659) slice 2, PR-1) ([#672](https://github.com/Jaal-Yantra-Textiles/v2/issues/672)) ([b193d35](https://github.com/Jaal-Yantra-Textiles/v2/commit/b193d3517b23647d93a35b250f8bdb67c84a3518))
* **#496:** inventory-order payment file attachments via link table ([#620](https://github.com/Jaal-Yantra-Textiles/v2/issues/620)) ([5a358c9](https://github.com/Jaal-Yantra-Textiles/v2/commit/5a358c968407f68419d9245fe448f1c94de45c52)), closes [#496](https://github.com/Jaal-Yantra-Textiles/v2/issues/496) [#496](https://github.com/Jaal-Yantra-Textiles/v2/issues/496)
* **#659:** marketing admin UI — /admin/marketing route + GMV headline strip + WinbacksView ([#690](https://github.com/Jaal-Yantra-Textiles/v2/issues/690)) ([44dfcfe](https://github.com/Jaal-Yantra-Textiles/v2/commit/44dfcfecccb13a6b0433e39ca4370efb38cdccdb)), closes [#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659) [#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659) [#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659) [#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659)
* **#659:** marketing module + 5 typed models + migration (slice 1) ([#671](https://github.com/Jaal-Yantra-Textiles/v2/issues/671)) ([dc2af4b](https://github.com/Jaal-Yantra-Textiles/v2/commit/dc2af4b37834126c3cb6015c9a866fac3e4cac0b)), closes [#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659)
* **#659:** newsletter AI authoring in the editor (not Data Plumbing) + blog Newsletter type ([#693](https://github.com/Jaal-Yantra-Textiles/v2/issues/693)) ([4b4d882](https://github.com/Jaal-Yantra-Textiles/v2/commit/4b4d88223bcaddb42d45a0f93fbc4133f21b09c9)), closes [#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659) [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457) [#691](https://github.com/Jaal-Yantra-Textiles/v2/issues/691)
* **marketing:** newsletter draft generator job ([#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659) §12.4) ([#687](https://github.com/Jaal-Yantra-Textiles/v2/issues/687)) ([58af529](https://github.com/Jaal-Yantra-Textiles/v2/commit/58af5294ce2c9b55dfd898f0b9b6824f9c9dc239)), closes [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457)
* **#659:** Newsletter page_type + AI-draft pre-fill (last [#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659) item) ([#691](https://github.com/Jaal-Yantra-Textiles/v2/issues/691)) ([aa7620f](https://github.com/Jaal-Yantra-Textiles/v2/commit/aa7620f8f7974a3e142f6515a36f7c3b822e5128)), closes [#687](https://github.com/Jaal-Yantra-Textiles/v2/issues/687) [#687](https://github.com/Jaal-Yantra-Textiles/v2/issues/687)
* **marketing:** outreach engagement diff + list pure libs ([#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659) slice 4 · PR-4b) ([#679](https://github.com/Jaal-Yantra-Textiles/v2/issues/679)) ([c7cf323](https://github.com/Jaal-Yantra-Textiles/v2/commit/c7cf3235d59afa127563a55ba3320684228a8387)), closes [#484](https://github.com/Jaal-Yantra-Textiles/v2/issues/484)
* **#604:** partner design-brief CRUD API routes (slice C) ([#662](https://github.com/Jaal-Yantra-Textiles/v2/issues/662)) ([ca6c929](https://github.com/Jaal-Yantra-Textiles/v2/commit/ca6c929553d2b51f978b9b7d996d09b004fca733)), closes [#604](https://github.com/Jaal-Yantra-Textiles/v2/issues/604) [#661](https://github.com/Jaal-Yantra-Textiles/v2/issues/661) [#661](https://github.com/Jaal-Yantra-Textiles/v2/issues/661)
* **#348:** partner tax-ID typed columns + platform fallback resolver ([#652](https://github.com/Jaal-Yantra-Textiles/v2/issues/652)) ([07a1db8](https://github.com/Jaal-Yantra-Textiles/v2/commit/07a1db820bfc0f6b372839dfe2ea6cf1122080ad)), closes [#348](https://github.com/Jaal-Yantra-Textiles/v2/issues/348)
* **#639:** partner-ui Shiprocket label + attach-AWB buttons (render slice) ([#655](https://github.com/Jaal-Yantra-Textiles/v2/issues/655)) ([25b5e96](https://github.com/Jaal-Yantra-Textiles/v2/commit/25b5e96a2716f7183d556d3206da2c56a7fa05a9)), closes [#639](https://github.com/Jaal-Yantra-Textiles/v2/issues/639) [#639](https://github.com/Jaal-Yantra-Textiles/v2/issues/639) [#646](https://github.com/Jaal-Yantra-Textiles/v2/issues/646)
* **#348:** platform tax-identity table + carrier-label fallback (slice B) ([#656](https://github.com/Jaal-Yantra-Textiles/v2/issues/656)) ([a65df44](https://github.com/Jaal-Yantra-Textiles/v2/commit/a65df446106ff027e4f6c3d08031497130d56298)), closes [#348](https://github.com/Jaal-Yantra-Textiles/v2/issues/348) [#348](https://github.com/Jaal-Yantra-Textiles/v2/issues/348) [#348](https://github.com/Jaal-Yantra-Textiles/v2/issues/348) [#348](https://github.com/Jaal-Yantra-Textiles/v2/issues/348) [#348](https://github.com/Jaal-Yantra-Textiles/v2/issues/348)
* **#452:** post-delivery feedback request + email trigger ([#619](https://github.com/Jaal-Yantra-Textiles/v2/issues/619)) ([aa23f6a](https://github.com/Jaal-Yantra-Textiles/v2/commit/aa23f6a382aa06fa4513b1b0cd1fea797c1de506)), closes [#452](https://github.com/Jaal-Yantra-Textiles/v2/issues/452) [#450](https://github.com/Jaal-Yantra-Textiles/v2/issues/450)
* **marketing:** pure compute-snapshot metric math + IST day boundary ([#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659) slice 3 · PR-3a) ([#676](https://github.com/Jaal-Yantra-Textiles/v2/issues/676)) ([af4a3a5](https://github.com/Jaal-Yantra-Textiles/v2/commit/af4a3a57e724e467b98dca3bd6fc4a7ca476bdb3))
* **#659:** recover stacked children [#673](https://github.com/Jaal-Yantra-Textiles/v2/issues/673)/[#677](https://github.com/Jaal-Yantra-Textiles/v2/issues/677)/[#680](https://github.com/Jaal-Yantra-Textiles/v2/issues/680)/[#681](https://github.com/Jaal-Yantra-Textiles/v2/issues/681) (squash-stack drain) ([#682](https://github.com/Jaal-Yantra-Textiles/v2/issues/682)) ([9226a9c](https://github.com/Jaal-Yantra-Textiles/v2/commit/9226a9c209f0cc0955b9c6c0ec7d4ce04e2f4d4d)), closes [#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659) [#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659) [#672](https://github.com/Jaal-Yantra-Textiles/v2/issues/672) [#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659) [#676](https://github.com/Jaal-Yantra-Textiles/v2/issues/676) [#559](https://github.com/Jaal-Yantra-Textiles/v2/issues/559) [#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659) [#484](https://github.com/Jaal-Yantra-Textiles/v2/issues/484) [#508](https://github.com/Jaal-Yantra-Textiles/v2/issues/508) [#679](https://github.com/Jaal-Yantra-Textiles/v2/issues/679) [#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659) [#508](https://github.com/Jaal-Yantra-Textiles/v2/issues/508)
* **#628:** render + persist AI fields in the social-platform EDIT form ([#631](https://github.com/Jaal-Yantra-Textiles/v2/issues/631)) ([f487f7f](https://github.com/Jaal-Yantra-Textiles/v2/commit/f487f7fcfef31d83d77a902d40bdfaa1619d4879)), closes [#628](https://github.com/Jaal-Yantra-Textiles/v2/issues/628) [#427](https://github.com/Jaal-Yantra-Textiles/v2/issues/427) [#621](https://github.com/Jaal-Yantra-Textiles/v2/issues/621) [#427](https://github.com/Jaal-Yantra-Textiles/v2/issues/427)
* **#659:** run marketing ideas-email from Data Plumbing console (manual dry-run/apply) ([#685](https://github.com/Jaal-Yantra-Textiles/v2/issues/685)) ([7494aea](https://github.com/Jaal-Yantra-Textiles/v2/commit/7494aeab8ff81f81e4af37fb54f64332400c8b5b)), closes [#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659) [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457) [#684](https://github.com/Jaal-Yantra-Textiles/v2/issues/684)
* **#569:** S1b overview engagement metric cards (bounce/duration/pages/sessions) ([#630](https://github.com/Jaal-Yantra-Textiles/v2/issues/630)) ([7a47fd1](https://github.com/Jaal-Yantra-Textiles/v2/commit/7a47fd1e549012adc859b0d710cbb7c4b5534c11)), closes [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569)
* **#569:** S3 Traffic Sources ranked bars (stacked on [#630](https://github.com/Jaal-Yantra-Textiles/v2/issues/630)) ([#632](https://github.com/Jaal-Yantra-Textiles/v2/issues/632)) ([a581b07](https://github.com/Jaal-Yantra-Textiles/v2/commit/a581b07ef5afcbdf0f549e2373833d48f41c2be4)), closes [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569)
* **#569:** S4 Top 404s (broken-links) card (stacked on [#632](https://github.com/Jaal-Yantra-Textiles/v2/issues/632)) ([#633](https://github.com/Jaal-Yantra-Textiles/v2/issues/633)) ([e9c1c27](https://github.com/Jaal-Yantra-Textiles/v2/commit/e9c1c27cd092b6c97a911d299b4a4ea52361058c)), closes [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) [#559](https://github.com/Jaal-Yantra-Textiles/v2/issues/559)
* **#569:** S8 — visitors timeseries hour/day interval toggle (stacked on [#636](https://github.com/Jaal-Yantra-Textiles/v2/issues/636), merge parent-first) ([#637](https://github.com/Jaal-Yantra-Textiles/v2/issues/637)) ([f22046f](https://github.com/Jaal-Yantra-Textiles/v2/commit/f22046fb33a29654dacf4df60e8058c659c5c72c)), closes [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) [#559](https://github.com/Jaal-Yantra-Textiles/v2/issues/559) [#632](https://github.com/Jaal-Yantra-Textiles/v2/issues/632) [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) [#633](https://github.com/Jaal-Yantra-Textiles/v2/issues/633) [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) [#634](https://github.com/Jaal-Yantra-Textiles/v2/issues/634) [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569)
* **marketing:** send-ideas-email workflow + template seed ([#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659) slice 2 · PR-3) ([#674](https://github.com/Jaal-Yantra-Textiles/v2/issues/674)) ([daec580](https://github.com/Jaal-Yantra-Textiles/v2/commit/daec5805959e589d68cac8a40921af3cadc0f55c))
* **partner:** Shiprocket label + attach-AWB parity routes ([#639](https://github.com/Jaal-Yantra-Textiles/v2/issues/639)) ([#646](https://github.com/Jaal-Yantra-Textiles/v2/issues/646)) ([bc8c1e5](https://github.com/Jaal-Yantra-Textiles/v2/commit/bc8c1e50618ff9d134d287f020851986eb4464fd)), closes [#641](https://github.com/Jaal-Yantra-Textiles/v2/issues/641)
* **#623:** show the per-order partner fee on the order view (admin + partner-ui) ([#624](https://github.com/Jaal-Yantra-Textiles/v2/issues/624)) ([617b7ad](https://github.com/Jaal-Yantra-Textiles/v2/commit/617b7ad05084758decf8eee9b92b9c3898e3201b)), closes [#623](https://github.com/Jaal-Yantra-Textiles/v2/issues/623) [#336](https://github.com/Jaal-Yantra-Textiles/v2/issues/336)
* **#613:** warn on non-[@cf](https://github.com/cf) Cloudflare AI model (free Workers AI vs paid Gateway) ([#621](https://github.com/Jaal-Yantra-Textiles/v2/issues/621)) ([b77623e](https://github.com/Jaal-Yantra-Textiles/v2/commit/b77623ebf11b993c2933e03ffda87cf9d2b5f86f)), closes [#613](https://github.com/Jaal-Yantra-Textiles/v2/issues/613) [#613](https://github.com/Jaal-Yantra-Textiles/v2/issues/613) [#589](https://github.com/Jaal-Yantra-Textiles/v2/issues/589)
* **marketing:** WhatsApp daily-summary Data-Plumbing job ([#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659) §12.6) [stacked on [#688](https://github.com/Jaal-Yantra-Textiles/v2/issues/688)] ([#689](https://github.com/Jaal-Yantra-Textiles/v2/issues/689)) ([2e3ec69](https://github.com/Jaal-Yantra-Textiles/v2/commit/2e3ec69ed20041c5a008eb7770ab73f54068fb55)), closes [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457) [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457) [#664](https://github.com/Jaal-Yantra-Textiles/v2/issues/664) [#687](https://github.com/Jaal-Yantra-Textiles/v2/issues/687) [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457) [#687](https://github.com/Jaal-Yantra-Textiles/v2/issues/687)
* **marketing:** winback targeting Data-Plumbing job ([#659](https://github.com/Jaal-Yantra-Textiles/v2/issues/659) §12.5) [stacked on [#687](https://github.com/Jaal-Yantra-Textiles/v2/issues/687)] ([#688](https://github.com/Jaal-Yantra-Textiles/v2/issues/688)) ([5b52c84](https://github.com/Jaal-Yantra-Textiles/v2/commit/5b52c84b9b1d036e41dceb8c094f29f10ae61978)), closes [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457) [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457) [#664](https://github.com/Jaal-Yantra-Textiles/v2/issues/664)

# [13.41.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.40.0...v13.41.0) (2026-06-22)


### Bug Fixes

* **#501:** add server-side /admin/exchange-rates proxy to fix CORS ([#614](https://github.com/Jaal-Yantra-Textiles/v2/issues/614)) ([eb701d3](https://github.com/Jaal-Yantra-Textiles/v2/commit/eb701d37640b83da3b682a042a187e0efd1e7d26))
* **ai:** fold system prompt into user message for OpenAI-compatible providers ([#611](https://github.com/Jaal-Yantra-Textiles/v2/issues/611)) ([9b0db3e](https://github.com/Jaal-Yantra-Textiles/v2/commit/9b0db3e0db1db99d8febe730e541bf3501d4399c)), closes [#589](https://github.com/Jaal-Yantra-Textiles/v2/issues/589)
* **#558:** raise analytics Filters popover above RouteFocusModal ([#612](https://github.com/Jaal-Yantra-Textiles/v2/issues/612)) ([cb1f842](https://github.com/Jaal-Yantra-Textiles/v2/commit/cb1f8429835fc1bfada33778113778b8f452dcb7)), closes [#558](https://github.com/Jaal-Yantra-Textiles/v2/issues/558)


### Features

* **#450:** add partner-welcome, order-feedback, payment-receipt email templates ([#618](https://github.com/Jaal-Yantra-Textiles/v2/issues/618)) ([7ca4378](https://github.com/Jaal-Yantra-Textiles/v2/commit/7ca4378f91d6ee414ebf13b5cfc6c1a0f7342879)), closes [#450](https://github.com/Jaal-Yantra-Textiles/v2/issues/450) [#450](https://github.com/Jaal-Yantra-Textiles/v2/issues/450) [#452](https://github.com/Jaal-Yantra-Textiles/v2/issues/452) [#496](https://github.com/Jaal-Yantra-Textiles/v2/issues/496)
* **#453:** admin broadcast notifications to all/filtered partners ([#617](https://github.com/Jaal-Yantra-Textiles/v2/issues/617)) ([9cc44c0](https://github.com/Jaal-Yantra-Textiles/v2/commit/9cc44c051bca502bbec4e04f5ace4d5406537600)), closes [#453](https://github.com/Jaal-Yantra-Textiles/v2/issues/453)
* **#568:** goals create modal, fix edit drawer crash, fix custom-goal subscriber ([#615](https://github.com/Jaal-Yantra-Textiles/v2/issues/615)) ([2e15f69](https://github.com/Jaal-Yantra-Textiles/v2/commit/2e15f6931732cc1b52d227cd6a37e2bb1dd10df0))
* **#449:** per-partner storefront recovery URLs for abandoned carts ([#616](https://github.com/Jaal-Yantra-Textiles/v2/issues/616)) ([fb03e76](https://github.com/Jaal-Yantra-Textiles/v2/commit/fb03e7640a1ecca85b52c0d16feaddcd4a6d98e6)), closes [#449](https://github.com/Jaal-Yantra-Textiles/v2/issues/449) [#521](https://github.com/Jaal-Yantra-Textiles/v2/issues/521)
* **589:** resolve digest AI-summary provider from External Platforms (item 4) ([#610](https://github.com/Jaal-Yantra-Textiles/v2/issues/610)) ([3bf87ac](https://github.com/Jaal-Yantra-Textiles/v2/commit/3bf87ac3a384be1bec68bf13a89dfe967a2dcac9)), closes [#589](https://github.com/Jaal-Yantra-Textiles/v2/issues/589) [#589](https://github.com/Jaal-Yantra-Textiles/v2/issues/589)

# [13.40.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.39.0...v13.40.0) (2026-06-21)


### Bug Fixes

* **analytics:** [#344](https://github.com/Jaal-Yantra-Textiles/v2/issues/344) — preserve raw body for ingest-batch HMAC ([#548](https://github.com/Jaal-Yantra-Textiles/v2/issues/548)) ([ab08ff5](https://github.com/Jaal-Yantra-Textiles/v2/commit/ab08ff5be7ce135fbeb774d91c27276c78d8f7e1))
* **stats:** bound aggregate_data metrics to a date window ([#522](https://github.com/Jaal-Yantra-Textiles/v2/issues/522)) ([#543](https://github.com/Jaal-Yantra-Textiles/v2/issues/543)) ([74761b2](https://github.com/Jaal-Yantra-Textiles/v2/commit/74761b2ebc20aeddb660def59824f1d79838ad07))
* **infra:** set ANALYTICS_BATCH_INGEST on medusa-worker too ([#559](https://github.com/Jaal-Yantra-Textiles/v2/issues/559)) ([#567](https://github.com/Jaal-Yantra-Textiles/v2/issues/567)) ([b326d4a](https://github.com/Jaal-Yantra-Textiles/v2/commit/b326d4aa25793af402ebc2035efe861c11da6045)), closes [#565](https://github.com/Jaal-Yantra-Textiles/v2/issues/565)
* **#498:** stop double-counting parent vs child production runs in product widget ([#595](https://github.com/Jaal-Yantra-Textiles/v2/issues/595)) ([e7a3911](https://github.com/Jaal-Yantra-Textiles/v2/commit/e7a391142334ad81c5131b3a8791d9461b2cc15d)), closes [#498](https://github.com/Jaal-Yantra-Textiles/v2/issues/498)
* **analytics:** worker must omit null optional fields, not send them ([#344](https://github.com/Jaal-Yantra-Textiles/v2/issues/344)) ([#556](https://github.com/Jaal-Yantra-Textiles/v2/issues/556)) ([348570b](https://github.com/Jaal-Yantra-Textiles/v2/commit/348570b18556bbc45d474a54de105f0bc2075e17))


### Features

* **ops:** [#336](https://github.com/Jaal-Yantra-Textiles/v2/issues/336) Slice 5 — backfill-partner-order-fees maintenance job ([#542](https://github.com/Jaal-Yantra-Textiles/v2/issues/542)) ([4079007](https://github.com/Jaal-Yantra-Textiles/v2/commit/4079007770f6e5ac947481bc9f1704d2a8e77f91))
* **analytics:** [#344](https://github.com/Jaal-Yantra-Textiles/v2/issues/344) slice 1 — POST /web/analytics/ingest-batch (authed bulk ingest) ([#547](https://github.com/Jaal-Yantra-Textiles/v2/issues/547)) ([50c40d2](https://github.com/Jaal-Yantra-Textiles/v2/commit/50c40d2a8d2ff85458b7f86864e6a23fe051bbb3))
* **analytics:** [#344](https://github.com/Jaal-Yantra-Textiles/v2/issues/344) slice 2 — Cloudflare edge collect worker ([#553](https://github.com/Jaal-Yantra-Textiles/v2/issues/553)) ([22a6fc8](https://github.com/Jaal-Yantra-Textiles/v2/commit/22a6fc8518411967d6a4abc3c5ea37f58dbc22b4))
* **ops:** [#508](https://github.com/Jaal-Yantra-Textiles/v2/issues/508) — filter GET /maintenance-jobs/runs by batch_id ([#517](https://github.com/Jaal-Yantra-Textiles/v2/issues/517)) ([5adc4f5](https://github.com/Jaal-Yantra-Textiles/v2/commit/5adc4f535cdcba9452407ec0caf062033992dc28))
* **ops:** [#508](https://github.com/Jaal-Yantra-Textiles/v2/issues/508) — repair-inventory-raw-material-links maintenance job ([#533](https://github.com/Jaal-Yantra-Textiles/v2/issues/533)) ([d47e715](https://github.com/Jaal-Yantra-Textiles/v2/commit/d47e71538fac3d0affb9d2d7746e62d606cea9a9))
* **ops:** [#508](https://github.com/Jaal-Yantra-Textiles/v2/issues/508) batch-run schema — ops_maintenance_batch model + run ALTER ([#510](https://github.com/Jaal-Yantra-Textiles/v2/issues/510)) ([ac762d9](https://github.com/Jaal-Yantra-Textiles/v2/commit/ac762d9ea1429d09d49fb3c9bff60d8df45ca494))
* **ops:** [#508](https://github.com/Jaal-Yantra-Textiles/v2/issues/508) Data Plumbing UI — table-oriented redesign ([#523](https://github.com/Jaal-Yantra-Textiles/v2/issues/523)) ([7e411f6](https://github.com/Jaal-Yantra-Textiles/v2/commit/7e411f644234c10ba52b433218b390c67ad4b504))
* **ops:** [#508](https://github.com/Jaal-Yantra-Textiles/v2/issues/508) Data Plumbing v2 — batch history data hooks + UI redesign spec ([#516](https://github.com/Jaal-Yantra-Textiles/v2/issues/516)) ([945b482](https://github.com/Jaal-Yantra-Textiles/v2/commit/945b4824bc5e4d8c0792a1541cdfcc2668b0bba1))
* **ops:** [#508](https://github.com/Jaal-Yantra-Textiles/v2/issues/508) Data Plumbing v2 slice 2 — batch run endpoint ([#511](https://github.com/Jaal-Yantra-Textiles/v2/issues/511)) ([e337dc7](https://github.com/Jaal-Yantra-Textiles/v2/commit/e337dc78c252b7ec5a0afd9013b7c00739224364))
* **ops:** [#508](https://github.com/Jaal-Yantra-Textiles/v2/issues/508) slice 4 — repair-partner-region-links maintenance job ([#513](https://github.com/Jaal-Yantra-Textiles/v2/issues/513)) ([502c0c3](https://github.com/Jaal-Yantra-Textiles/v2/commit/502c0c389e3c6473f4155400cba07bea1d54073e))
* **ops:** [#508](https://github.com/Jaal-Yantra-Textiles/v2/issues/508) slice 6 — backfill-consumption-log-production-run-id job ([#515](https://github.com/Jaal-Yantra-Textiles/v2/issues/515)) ([ee70c3b](https://github.com/Jaal-Yantra-Textiles/v2/commit/ee70c3b4f5ca50904595bb7b8acbe04955c8c013))
* **analytics:** [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) S7a — paginated website sessions list endpoint ([#574](https://github.com/Jaal-Yantra-Textiles/v2/issues/574)) ([06a7c1f](https://github.com/Jaal-Yantra-Textiles/v2/commit/06a7c1f51287ad3ca0138146eae7a3fe3e4e0e33))
* **analytics:** add full-URL referrer breakdown dimension ([#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) S6) ([#573](https://github.com/Jaal-Yantra-Textiles/v2/issues/573)) ([a0bf31f](https://github.com/Jaal-Yantra-Textiles/v2/commit/a0bf31f56450ee126e339abc102a3d292ef224ca))
* **partners:** add GET /partners/designs/:id/used-in parity route ([#337](https://github.com/Jaal-Yantra-Textiles/v2/issues/337)) ([#524](https://github.com/Jaal-Yantra-Textiles/v2/issues/524)) ([3520bea](https://github.com/Jaal-Yantra-Textiles/v2/commit/3520beadb1d3ca1241b12ef748798dbf309fe810))
* **#541:** admin partner transaction-fee ledger UI ([#336](https://github.com/Jaal-Yantra-Textiles/v2/issues/336) Slice 4 consumer) ([#544](https://github.com/Jaal-Yantra-Textiles/v2/issues/544)) ([9e8f2a0](https://github.com/Jaal-Yantra-Textiles/v2/commit/9e8f2a07845ea4bdf471e165c08674d48e45153a)), closes [#541](https://github.com/Jaal-Yantra-Textiles/v2/issues/541)
* **#589:** AI summary data contract in partner digest email (slice 3) ([#592](https://github.com/Jaal-Yantra-Textiles/v2/issues/592)) ([4dc580f](https://github.com/Jaal-Yantra-Textiles/v2/commit/4dc580f6d4a7a0283d3f407c83f0d4bd80a062b2)), closes [#589](https://github.com/Jaal-Yantra-Textiles/v2/issues/589) [#591](https://github.com/Jaal-Yantra-Textiles/v2/issues/591)
* **#589:** AI weekly summary generation for partner digest (default-off) ([#593](https://github.com/Jaal-Yantra-Textiles/v2/issues/593)) ([4f729ee](https://github.com/Jaal-Yantra-Textiles/v2/commit/4f729ee9d7da41b3e58689acc8c32e8871b7b426)), closes [#589](https://github.com/Jaal-Yantra-Textiles/v2/issues/589) [#592](https://github.com/Jaal-Yantra-Textiles/v2/issues/592)
* **ops:** backfill-stats-panel-window maintenance job ([#522](https://github.com/Jaal-Yantra-Textiles/v2/issues/522)) ([#552](https://github.com/Jaal-Yantra-Textiles/v2/issues/552)) ([bb40fa9](https://github.com/Jaal-Yantra-Textiles/v2/commit/bb40fa95219d823d11e2465b8669e2749488bb4e))
* **ops:** batch-run history endpoints ([#508](https://github.com/Jaal-Yantra-Textiles/v2/issues/508) Data Plumbing v2, slice 3) ([#512](https://github.com/Jaal-Yantra-Textiles/v2/issues/512)) ([fdc41e3](https://github.com/Jaal-Yantra-Textiles/v2/commit/fdc41e38990128b2f3b03cd966fcaa9b91ad1fa4))
* **analytics:** breakdown react-query hooks + UI spec ([#559](https://github.com/Jaal-Yantra-Textiles/v2/issues/559) slice 4) ([#564](https://github.com/Jaal-Yantra-Textiles/v2/issues/564)) ([f94bc7c](https://github.com/Jaal-Yantra-Textiles/v2/commit/f94bc7ca3c208bc0c94ecc249b03407a5842c09c)), closes [#562](https://github.com/Jaal-Yantra-Textiles/v2/issues/562) [#562](https://github.com/Jaal-Yantra-Textiles/v2/issues/562)
* **analytics:** browser-side country capture via timezone ([#559](https://github.com/Jaal-Yantra-Textiles/v2/issues/559) slice 6) ([#563](https://github.com/Jaal-Yantra-Textiles/v2/issues/563)) ([66a8788](https://github.com/Jaal-Yantra-Textiles/v2/commit/66a87888cdbf9a8ea0e6a6f01dee346f21edf56e))
* **ops:** Data Plumbing v2 batch-history UI render slice ([#508](https://github.com/Jaal-Yantra-Textiles/v2/issues/508)) ([#518](https://github.com/Jaal-Yantra-Textiles/v2/issues/518)) ([089d47c](https://github.com/Jaal-Yantra-Textiles/v2/commit/089d47c67f663a5cbc658d64a11d34d7b2ace751))
* **581/589:** digest recipient filter — only mail partners with a live storefront ([#590](https://github.com/Jaal-Yantra-Textiles/v2/issues/590)) ([61a4946](https://github.com/Jaal-Yantra-Textiles/v2/commit/61a4946220b552e545235f5182a745d1e026fb5f))
* **partners:** GET /partners/designs/:designId/tasks ([#337](https://github.com/Jaal-Yantra-Textiles/v2/issues/337) parity) ([#528](https://github.com/Jaal-Yantra-Textiles/v2/issues/528)) ([572dd41](https://github.com/Jaal-Yantra-Textiles/v2/commit/572dd41a61c4c281a69dc3a51aeb36edbbf4a51f))
* **partners:** GET /partners/designs/:id/revisions ([#337](https://github.com/Jaal-Yantra-Textiles/v2/issues/337) parity) ([#520](https://github.com/Jaal-Yantra-Textiles/v2/issues/520)) ([0d0832a](https://github.com/Jaal-Yantra-Textiles/v2/commit/0d0832a6594eede32ce5467ce0412b4e9822a89c))
* **admin:** global q search on /admin/partners + /admin/websites lists ([#550](https://github.com/Jaal-Yantra-Textiles/v2/issues/550)) ([0012517](https://github.com/Jaal-Yantra-Textiles/v2/commit/001251745d15e7e9864891f2354db68e4aeeba6a))
* **analytics:** granular breakdown endpoint ([#559](https://github.com/Jaal-Yantra-Textiles/v2/issues/559) slice 3) ([#562](https://github.com/Jaal-Yantra-Textiles/v2/issues/562)) ([bad56b0](https://github.com/Jaal-Yantra-Textiles/v2/commit/bad56b0e05ed3e5c3da9d6391efeeedd78059611))
* **analytics:** in-house Redis queue ingestion ([#559](https://github.com/Jaal-Yantra-Textiles/v2/issues/559) slices 1-2) ([#561](https://github.com/Jaal-Yantra-Textiles/v2/issues/561)) ([1495737](https://github.com/Jaal-Yantra-Textiles/v2/commit/149573722d20d029ec184ff90c67cfed73ded0b9))
* **partners:** mirror admin design revise to partner-ui ([#337](https://github.com/Jaal-Yantra-Textiles/v2/issues/337)) [stacked on [#530](https://github.com/Jaal-Yantra-Textiles/v2/issues/530)] ([#531](https://github.com/Jaal-Yantra-Textiles/v2/issues/531)) ([ecf5af8](https://github.com/Jaal-Yantra-Textiles/v2/commit/ecf5af86f7c385b3c96f9fc398f3c3f5932c10d7))
* **analytics:** multi-instance-safe live count via DB-poll refresh ([#344](https://github.com/Jaal-Yantra-Textiles/v2/issues/344)) ([#551](https://github.com/Jaal-Yantra-Textiles/v2/issues/551)) ([abfe2ec](https://github.com/Jaal-Yantra-Textiles/v2/commit/abfe2eca1e8bc04cbefdb73100a93345d2d63c63))
* **analytics:** OpenPanel-style breakdown explorer UI ([#559](https://github.com/Jaal-Yantra-Textiles/v2/issues/559) slice 4 render) ([#566](https://github.com/Jaal-Yantra-Textiles/v2/issues/566)) ([c58a593](https://github.com/Jaal-Yantra-Textiles/v2/commit/c58a59302cf9328a51587e4b5ae15c6cb3f8b3f5)), closes [#564](https://github.com/Jaal-Yantra-Textiles/v2/issues/564) [#562](https://github.com/Jaal-Yantra-Textiles/v2/issues/562)
* **#576:** order cancellation → customer email (slice A) ([#577](https://github.com/Jaal-Yantra-Textiles/v2/issues/577)) ([bf07612](https://github.com/Jaal-Yantra-Textiles/v2/commit/bf07612e38d015c5f2657e41225b1077ae7b1073)), closes [#576](https://github.com/Jaal-Yantra-Textiles/v2/issues/576)
* **analytics:** outbound link_out capture + top-outbound-links endpoint ([#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) S5a) ([#572](https://github.com/Jaal-Yantra-Textiles/v2/issues/572)) ([1a0422b](https://github.com/Jaal-Yantra-Textiles/v2/commit/1a0422bb44ba1238dce6f690de68dd9e3a89b49d))
* **analytics:** overview session engagement metrics ([#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) S1) ([#570](https://github.com/Jaal-Yantra-Textiles/v2/issues/570)) ([a6a2223](https://github.com/Jaal-Yantra-Textiles/v2/commit/a6a2223e25bf6b6c8f3a57858944a472ca6cc1f9))
* **#337:** partner depth/normal-map route — POST /partners/designs/:designId/segment/depth ([#530](https://github.com/Jaal-Yantra-Textiles/v2/issues/530)) ([72210eb](https://github.com/Jaal-Yantra-Textiles/v2/commit/72210ebd6edb714b675f224d3f171342db9b688f)), closes [#337](https://github.com/Jaal-Yantra-Textiles/v2/issues/337)
* **#337:** partner design components (BOM children) parity ([#527](https://github.com/Jaal-Yantra-Textiles/v2/issues/527)) ([fd982c7](https://github.com/Jaal-Yantra-Textiles/v2/commit/fd982c7fad8f477c512bbc48bacb2e7f9f5afaf2)), closes [#337](https://github.com/Jaal-Yantra-Textiles/v2/issues/337)
* **#337:** partner design tasks create (POST) parity ([#532](https://github.com/Jaal-Yantra-Textiles/v2/issues/532)) ([47f0c86](https://github.com/Jaal-Yantra-Textiles/v2/commit/47f0c862252cf4168152878ea207045ab2a206f6)), closes [#337](https://github.com/Jaal-Yantra-Textiles/v2/issues/337)
* **analytics:** partner storefront digest compute ([#581](https://github.com/Jaal-Yantra-Textiles/v2/issues/581) S1) ([#582](https://github.com/Jaal-Yantra-Textiles/v2/issues/582)) ([790c124](https://github.com/Jaal-Yantra-Textiles/v2/commit/790c1243a8dae5328b301585a714a6bb65da8603)), closes [#578](https://github.com/Jaal-Yantra-Textiles/v2/issues/578) [#559](https://github.com/Jaal-Yantra-Textiles/v2/issues/559) [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) [#559](https://github.com/Jaal-Yantra-Textiles/v2/issues/559) [#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) [#559](https://github.com/Jaal-Yantra-Textiles/v2/issues/559)
* **analytics:** partner storefront digest email ([#581](https://github.com/Jaal-Yantra-Textiles/v2/issues/581) S2) ([#583](https://github.com/Jaal-Yantra-Textiles/v2/issues/583)) ([731eff1](https://github.com/Jaal-Yantra-Textiles/v2/commit/731eff1b32a61f804510e443913382540ab1b163)), closes [#582](https://github.com/Jaal-Yantra-Textiles/v2/issues/582) [#578](https://github.com/Jaal-Yantra-Textiles/v2/issues/578)
* **#336:** partner transaction-fee accrual subscriber [stacked on [#536](https://github.com/Jaal-Yantra-Textiles/v2/issues/536)] ([#537](https://github.com/Jaal-Yantra-Textiles/v2/issues/537)) ([a6e1a5e](https://github.com/Jaal-Yantra-Textiles/v2/commit/a6e1a5e1fddf9ff356b6511a659fc49e545643a8)), closes [#336](https://github.com/Jaal-Yantra-Textiles/v2/issues/336)
* **#336:** partner transaction-fee read API [Slice 4, stacked on [#538](https://github.com/Jaal-Yantra-Textiles/v2/issues/538)] ([#539](https://github.com/Jaal-Yantra-Textiles/v2/issues/539)) ([aee110d](https://github.com/Jaal-Yantra-Textiles/v2/commit/aee110d96975dbe1595d542fabd73d2d897465b2)), closes [#336](https://github.com/Jaal-Yantra-Textiles/v2/issues/336)
* **#336:** partner transaction-fee reversal subscriber [Slice 3, stacked on [#537](https://github.com/Jaal-Yantra-Textiles/v2/issues/537)] ([#538](https://github.com/Jaal-Yantra-Textiles/v2/issues/538)) ([d5eaa95](https://github.com/Jaal-Yantra-Textiles/v2/commit/d5eaa9528d507d1fe156d1126ac04e5bd26b4535)), closes [#336](https://github.com/Jaal-Yantra-Textiles/v2/issues/336)
* **#336:** partner_billing module + partner_fee model (Slice 0) ([#535](https://github.com/Jaal-Yantra-Textiles/v2/issues/535)) ([fca6f61](https://github.com/Jaal-Yantra-Textiles/v2/commit/fca6f6164b4c2c6538588d74f35d4c8f357825ca)), closes [#336](https://github.com/Jaal-Yantra-Textiles/v2/issues/336)
* **analytics:** partner-analytics-digest visual-flow op ([#581](https://github.com/Jaal-Yantra-Textiles/v2/issues/581) S3) ([#584](https://github.com/Jaal-Yantra-Textiles/v2/issues/584)) ([10c591c](https://github.com/Jaal-Yantra-Textiles/v2/commit/10c591c357cf61e46978fac3db6e523bfe146eee))
* **#521:** partner-aware abandoned-cart recovery URL + admin partner display ([#546](https://github.com/Jaal-Yantra-Textiles/v2/issues/546)) ([2476de9](https://github.com/Jaal-Yantra-Textiles/v2/commit/2476de996b8b7c05aa95575321ed57b6f3701aa4)), closes [#521](https://github.com/Jaal-Yantra-Textiles/v2/issues/521)
* **partners:** POST /partners/designs/:designId/segment ([#337](https://github.com/Jaal-Yantra-Textiles/v2/issues/337) parity) ([#529](https://github.com/Jaal-Yantra-Textiles/v2/issues/529)) ([b2ae9ec](https://github.com/Jaal-Yantra-Textiles/v2/commit/b2ae9ec383a2880a357f41f0ef7595ccf8bdcd48))
* **#576:** production-run lifecycle → partner email (slice B) ([#579](https://github.com/Jaal-Yantra-Textiles/v2/issues/579)) ([44dace4](https://github.com/Jaal-Yantra-Textiles/v2/commit/44dace4075fe774acd7ca053716e3784bcd32529)), closes [#576](https://github.com/Jaal-Yantra-Textiles/v2/issues/576)
* **email:** region-request → admin email alert ([#576](https://github.com/Jaal-Yantra-Textiles/v2/issues/576) slice C) ([#580](https://github.com/Jaal-Yantra-Textiles/v2/issues/580)) ([d027ca8](https://github.com/Jaal-Yantra-Textiles/v2/commit/d027ca81997bc158e12a46ff59235097775608d9))
* **#336:** resolvePartnerFeeRate fee-rate resolution (Slice 1) ([#536](https://github.com/Jaal-Yantra-Textiles/v2/issues/536)) ([9b7d837](https://github.com/Jaal-Yantra-Textiles/v2/commit/9b7d837e35be971c0815afdf4a56421b68e23210)), closes [#336](https://github.com/Jaal-Yantra-Textiles/v2/issues/336)
* **ops:** resync-product-partner-landing-url job ([#508](https://github.com/Jaal-Yantra-Textiles/v2/issues/508) slice 5) ([#514](https://github.com/Jaal-Yantra-Textiles/v2/issues/514)) ([f5d030a](https://github.com/Jaal-Yantra-Textiles/v2/commit/f5d030a281bd580be7a481a35944d2e9175b1162))
* **analytics:** seed weekly partner storefront digest flow ([#581](https://github.com/Jaal-Yantra-Textiles/v2/issues/581) S4) ([#586](https://github.com/Jaal-Yantra-Textiles/v2/issues/586)) ([23fd15f](https://github.com/Jaal-Yantra-Textiles/v2/commit/23fd15f8bdc71f54576d2b70df043aa86b204340)), closes [#582](https://github.com/Jaal-Yantra-Textiles/v2/issues/582) [#583](https://github.com/Jaal-Yantra-Textiles/v2/issues/583) [#584](https://github.com/Jaal-Yantra-Textiles/v2/issues/584)
* **analytics:** session entry/exit page breakdown endpoint ([#569](https://github.com/Jaal-Yantra-Textiles/v2/issues/569) S2) ([#571](https://github.com/Jaal-Yantra-Textiles/v2/issues/571)) ([9077539](https://github.com/Jaal-Yantra-Textiles/v2/commit/9077539f22bd65e8c393ccadaa74e15477f55c9c))
* **stats:** Share-publicly toggle + copy-link in panel editor ([#341](https://github.com/Jaal-Yantra-Textiles/v2/issues/341)) ([#519](https://github.com/Jaal-Yantra-Textiles/v2/issues/519)) ([9a5698f](https://github.com/Jaal-Yantra-Textiles/v2/commit/9a5698f5afd36d73e0799b5d5ca5da6226f64d1c)), closes [#472](https://github.com/Jaal-Yantra-Textiles/v2/issues/472) [#473](https://github.com/Jaal-Yantra-Textiles/v2/issues/473) [#474](https://github.com/Jaal-Yantra-Textiles/v2/issues/474)
* **#332:** wire partner task-assigned email + email E2E audit ([#575](https://github.com/Jaal-Yantra-Textiles/v2/issues/575)) ([edf56d0](https://github.com/Jaal-Yantra-Textiles/v2/commit/edf56d02cb45a28b1d434eef270ef6ce28c9aaec)), closes [#332](https://github.com/Jaal-Yantra-Textiles/v2/issues/332) [#332](https://github.com/Jaal-Yantra-Textiles/v2/issues/332) [#332](https://github.com/Jaal-Yantra-Textiles/v2/issues/332) [#332](https://github.com/Jaal-Yantra-Textiles/v2/issues/332)
* **#589:** zero-data "start sharing" nudge in partner digest email ([#591](https://github.com/Jaal-Yantra-Textiles/v2/issues/591)) ([5c86b49](https://github.com/Jaal-Yantra-Textiles/v2/commit/5c86b49687765177a6b35ea9411978dd3365e6a2)), closes [#589](https://github.com/Jaal-Yantra-Textiles/v2/issues/589) [#589](https://github.com/Jaal-Yantra-Textiles/v2/issues/589)

# [13.39.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.38.0...v13.39.0) (2026-06-18)


### Bug Fixes

* **visual-flows:** [#459](https://github.com/Jaal-Yantra-Textiles/v2/issues/459) — guard live executor against diamond double-exec + cycles ([#468](https://github.com/Jaal-Yantra-Textiles/v2/issues/468)) ([0591c82](https://github.com/Jaal-Yantra-Textiles/v2/commit/0591c820b5d79af0a048919c75fec8acff7849b7))
* **partners:** [#484](https://github.com/Jaal-Yantra-Textiles/v2/issues/484) honor q search + fix page-vs-set on inventory-orders list ([#489](https://github.com/Jaal-Yantra-Textiles/v2/issues/489)) ([6b3f659](https://github.com/Jaal-Yantra-Textiles/v2/commit/6b3f659431cace99a79890c5145f07dff1d7f05a)), closes [#487](https://github.com/Jaal-Yantra-Textiles/v2/issues/487) [#488](https://github.com/Jaal-Yantra-Textiles/v2/issues/488)
* **partners:** honor q search + pagination on customers list ([#484](https://github.com/Jaal-Yantra-Textiles/v2/issues/484)) ([#488](https://github.com/Jaal-Yantra-Textiles/v2/issues/488)) ([dda6712](https://github.com/Jaal-Yantra-Textiles/v2/commit/dda6712451df16dcd72371ba357519c98294efe7)), closes [#487](https://github.com/Jaal-Yantra-Textiles/v2/issues/487)
* **partners:** honor q search + pagination on inventory-items list ([#484](https://github.com/Jaal-Yantra-Textiles/v2/issues/484)) ([#487](https://github.com/Jaal-Yantra-Textiles/v2/issues/487)) ([427bd6d](https://github.com/Jaal-Yantra-Textiles/v2/commit/427bd6d7e653de5efa2e7a3d883fb880bd2db858))
* **ai:** product-description uses DashScope platform first, OpenRouter free-vision fallback ([#503](https://github.com/Jaal-Yantra-Textiles/v2/issues/503)) ([1c62f97](https://github.com/Jaal-Yantra-Textiles/v2/commit/1c62f97cafc0616367361866fbe7ee9e754514a0))
* **partners:** repair POST /partners/customers/:id/customer-groups 500 ([#495](https://github.com/Jaal-Yantra-Textiles/v2/issues/495)) ([#500](https://github.com/Jaal-Yantra-Textiles/v2/issues/500)) ([a6bfdf9](https://github.com/Jaal-Yantra-Textiles/v2/commit/a6bfdf9ea9120d5cc420c314b90b7d80bab08274))
* **validators:** stop .partial() update schemas injecting field defaults ([#474](https://github.com/Jaal-Yantra-Textiles/v2/issues/474)) ([1aca2fd](https://github.com/Jaal-Yantra-Textiles/v2/commit/1aca2fd517b4939cd1abfdb783a51976e3f105b8)), closes [#473](https://github.com/Jaal-Yantra-Textiles/v2/issues/473) [#341](https://github.com/Jaal-Yantra-Textiles/v2/issues/341) [#473](https://github.com/Jaal-Yantra-Textiles/v2/issues/473)
* **stats:** stop admin panel PUT from clobbering operation_options on partial updates ([#473](https://github.com/Jaal-Yantra-Textiles/v2/issues/473)) ([ac3c605](https://github.com/Jaal-Yantra-Textiles/v2/commit/ac3c6054d924f977204c2c2c82d01926fb737815)), closes [#341](https://github.com/Jaal-Yantra-Textiles/v2/issues/341)
* **visual-flows:** unblock prod build — don't statically resolve optional isolated-vm ([#493](https://github.com/Jaal-Yantra-Textiles/v2/issues/493)) ([df7d0bc](https://github.com/Jaal-Yantra-Textiles/v2/commit/df7d0bc80a9a3a2ea021455ee833a48e2824a3e8)), closes [#465](https://github.com/Jaal-Yantra-Textiles/v2/issues/465)
* **partners:** wire q search + fix page-vs-set bug on designs list ([#484](https://github.com/Jaal-Yantra-Textiles/v2/issues/484)) ([#490](https://github.com/Jaal-Yantra-Textiles/v2/issues/490)) ([652c99a](https://github.com/Jaal-Yantra-Textiles/v2/commit/652c99a1f2ba8dd39ec5eedc1f733b651ec36236)), closes [#487](https://github.com/Jaal-Yantra-Textiles/v2/issues/487) [#488](https://github.com/Jaal-Yantra-Textiles/v2/issues/488) [#489](https://github.com/Jaal-Yantra-Textiles/v2/issues/489)
* **partners:** wire q search on GET /partners/reservations ([#484](https://github.com/Jaal-Yantra-Textiles/v2/issues/484)) ([#491](https://github.com/Jaal-Yantra-Textiles/v2/issues/491)) ([d639784](https://github.com/Jaal-Yantra-Textiles/v2/commit/d6397842392ae4b4e67c5dc73cf7111296d69b1b))


### Features

* **visual-flows:** [#459](https://github.com/Jaal-Yantra-Textiles/v2/issues/459) P1 slice 5 — event subscriber fire-and-forget dispatch ([#467](https://github.com/Jaal-Yantra-Textiles/v2/issues/467)) ([9493368](https://github.com/Jaal-Yantra-Textiles/v2/commit/94933680d64635f7bd6d740ca44dbd6b13e72269))
* **currency:** [#485](https://github.com/Jaal-Yantra-Textiles/v2/issues/485) centralise default-currency selection onto pickDefaultCurrency ([#506](https://github.com/Jaal-Yantra-Textiles/v2/issues/506)) ([14c0176](https://github.com/Jaal-Yantra-Textiles/v2/commit/14c0176e189fc1ad19453fd4cb83aa2449a77f2e)), closes [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457) [#505](https://github.com/Jaal-Yantra-Textiles/v2/issues/505)
* **ops:** [#485](https://github.com/Jaal-Yantra-Textiles/v2/issues/485) resolveStoreCurrency helper + partner-order currency backfill job ([#505](https://github.com/Jaal-Yantra-Textiles/v2/issues/505)) ([9263da6](https://github.com/Jaal-Yantra-Textiles/v2/commit/9263da640c69ef9f049e1a03248954314d9df21a)), closes [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457)
* **admin:** [#485](https://github.com/Jaal-Yantra-Textiles/v2/issues/485) Settings → Data Plumbing ops console UI ([#507](https://github.com/Jaal-Yantra-Textiles/v2/issues/507)) ([3506202](https://github.com/Jaal-Yantra-Textiles/v2/commit/3506202c9d1516482ab3164676a5de4f9f9bd62b)), closes [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457)
* **ops:** add backfill-design-energy-costs maintenance job ([#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457)) ([#483](https://github.com/Jaal-Yantra-Textiles/v2/issues/483)) ([c5ab7ab](https://github.com/Jaal-Yantra-Textiles/v2/commit/c5ab7abc904b3d97f183e0419a3e02a2a4e51dd1)), closes [#480](https://github.com/Jaal-Yantra-Textiles/v2/issues/480) [#481](https://github.com/Jaal-Yantra-Textiles/v2/issues/481) [#482](https://github.com/Jaal-Yantra-Textiles/v2/issues/482)
* **ops:** add bulk recalculate-design-cost maintenance job ([#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457)) ([#478](https://github.com/Jaal-Yantra-Textiles/v2/issues/478)) ([e662e4b](https://github.com/Jaal-Yantra-Textiles/v2/commit/e662e4b23a1d2235c244a876b31f0aa7beb29742))
* **ops:** admin data-plumbing maintenance-jobs API ([#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457)) ([#470](https://github.com/Jaal-Yantra-Textiles/v2/issues/470)) ([05ca809](https://github.com/Jaal-Yantra-Textiles/v2/commit/05ca809a0b222af4ee626897600df2f749487f30))
* **ops:** audit-log retention/pruning job + fix phantom energy-cost diff ([#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457)) ([#502](https://github.com/Jaal-Yantra-Textiles/v2/issues/502)) ([d413db7](https://github.com/Jaal-Yantra-Textiles/v2/commit/d413db75dd1217e26f927cd509d12f61a6942515)), closes [#483](https://github.com/Jaal-Yantra-Textiles/v2/issues/483)
* **ops:** backfill-inventory-unit-cost maintenance job ([#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457)) ([#482](https://github.com/Jaal-Yantra-Textiles/v2/issues/482)) ([d927ef7](https://github.com/Jaal-Yantra-Textiles/v2/commit/d927ef7e32d1adf1a0652c1ee2119922c6f721d7)), closes [#480](https://github.com/Jaal-Yantra-Textiles/v2/issues/480) [#481](https://github.com/Jaal-Yantra-Textiles/v2/issues/481)
* **ops:** correct-production-run-cost maintenance job ([#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457)) ([#481](https://github.com/Jaal-Yantra-Textiles/v2/issues/481)) ([d7db6a0](https://github.com/Jaal-Yantra-Textiles/v2/commit/d7db6a07c90de9d54a71574d4a7449ad38e774d1)), closes [#456](https://github.com/Jaal-Yantra-Textiles/v2/issues/456)
* **google-merchant:** derive landing URL from partner storefront ([#377](https://github.com/Jaal-Yantra-Textiles/v2/issues/377)) ([#475](https://github.com/Jaal-Yantra-Textiles/v2/issues/475)) ([5cb7331](https://github.com/Jaal-Yantra-Textiles/v2/commit/5cb7331ad06216b6741a64f8640b2779bf20cb0a))
* **ops:** durable audit log for maintenance jobs ([#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457)) ([#480](https://github.com/Jaal-Yantra-Textiles/v2/issues/480)) ([0d42aff](https://github.com/Jaal-Yantra-Textiles/v2/commit/0d42aff554d83ef82db6d06c834f915337ff2f7b))
* **visual-flows:** gate runtime npm install behind env flag [[#459](https://github.com/Jaal-Yantra-Textiles/v2/issues/459)] ([#464](https://github.com/Jaal-Yantra-Textiles/v2/issues/464)) ([b01c15f](https://github.com/Jaal-Yantra-Textiles/v2/commit/b01c15f20a67bdb013d33f59585978c4f70543ad)), closes [#1](https://github.com/Jaal-Yantra-Textiles/v2/issues/1)
* **visual-flows:** isolated-vm sandbox for execute_code [[#459](https://github.com/Jaal-Yantra-Textiles/v2/issues/459)] ([#465](https://github.com/Jaal-Yantra-Textiles/v2/issues/465)) ([14ca844](https://github.com/Jaal-Yantra-Textiles/v2/commit/14ca8444ac2b5e68d68a26b1be34428c78bcbec6)), closes [#1](https://github.com/Jaal-Yantra-Textiles/v2/issues/1)
* **visual-flows:** non-blocking enqueue-and-ack schedule scanner [[#459](https://github.com/Jaal-Yantra-Textiles/v2/issues/459)] ([#466](https://github.com/Jaal-Yantra-Textiles/v2/issues/466)) ([f1ca366](https://github.com/Jaal-Yantra-Textiles/v2/commit/f1ca36638ec3097c9fada4abecb4d2948934591b))
* **stats:** restore public panel REST endpoint + share-audit stamping ([#341](https://github.com/Jaal-Yantra-Textiles/v2/issues/341)) ([#472](https://github.com/Jaal-Yantra-Textiles/v2/issues/472)) ([e672c8f](https://github.com/Jaal-Yantra-Textiles/v2/commit/e672c8f86bfe4c3423eb77705f8e08d0ad2a0637)), closes [#20](https://github.com/Jaal-Yantra-Textiles/v2/issues/20) [#284](https://github.com/Jaal-Yantra-Textiles/v2/issues/284) [#283](https://github.com/Jaal-Yantra-Textiles/v2/issues/283)


### BREAKING CHANGES

* **visual-flows:** every deploy since #465 — so no merge to main (incl. the #484 partner
search fixes) has reached prod. Reference the specifier indirectly (typed as
string) so tsc skips resolution; runtime presence is still handled by the
existing try/catch.

Verified: with the module hidden, the literal form errors TS2307 and the
indirect form compiles clean.

Co-authored-by: Saransh Sharma <Saransh Sharma>
Co-authored-by: Claude Opus 4.8 (1M context) <noreply@anthropic.com>

# [13.38.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.37.0...v13.38.0) (2026-06-17)


### Bug Fixes

* **admin/desk:** [#420](https://github.com/Jaal-Yantra-Textiles/v2/issues/420) — recover dead routes, native segmented tabs, fix theme tokens ([#461](https://github.com/Jaal-Yantra-Textiles/v2/issues/461)) ([fdebbd4](https://github.com/Jaal-Yantra-Textiles/v2/commit/fdebbd479b9b1e452c450889073a7c4855bfa251))
* **admin:** [#421](https://github.com/Jaal-Yantra-Textiles/v2/issues/421) — correct RegionPartnerCoverageWidget injection zone ([#448](https://github.com/Jaal-Yantra-Textiles/v2/issues/448)) ([3fabe1f](https://github.com/Jaal-Yantra-Textiles/v2/commit/3fabe1f8754c942d4f5c5c93ae063d265799970c))
* **shipping:** [#435](https://github.com/Jaal-Yantra-Textiles/v2/issues/435) — derive Shiprocket pickup "shippable" from address, not phone OTP ([#438](https://github.com/Jaal-Yantra-Textiles/v2/issues/438)) ([cae54c9](https://github.com/Jaal-Yantra-Textiles/v2/commit/cae54c9503547be02d5730a6def363da2502548d)), closes [#404](https://github.com/Jaal-Yantra-Textiles/v2/issues/404) [#352](https://github.com/Jaal-Yantra-Textiles/v2/issues/352)
* **designs:** [#440](https://github.com/Jaal-Yantra-Textiles/v2/issues/440) — route custom-design variant through createProductVariantsWorkflow ([#442](https://github.com/Jaal-Yantra-Textiles/v2/issues/442)) ([7b15fcd](https://github.com/Jaal-Yantra-Textiles/v2/commit/7b15fcd922d27a65675e6288f1a849a490131686))
* **orders:** [#445](https://github.com/Jaal-Yantra-Textiles/v2/issues/445) — project legacy-only work-orders (inventory + design) onto the unified surface ([#447](https://github.com/Jaal-Yantra-Textiles/v2/issues/447)) ([505b226](https://github.com/Jaal-Yantra-Textiles/v2/commit/505b2262b3c1d60092a2a8d523d473aa356a1ddb))
* **designs/production-runs:** [#456](https://github.com/Jaal-Yantra-Textiles/v2/issues/456) — persist material cost on admin recalc + stop per-unit cost double-multiply ([#458](https://github.com/Jaal-Yantra-Textiles/v2/issues/458)) ([fb40028](https://github.com/Jaal-Yantra-Textiles/v2/commit/fb4002875350a8854c541aab0dffcb292e856c01)), closes [#457](https://github.com/Jaal-Yantra-Textiles/v2/issues/457) [#33](https://github.com/Jaal-Yantra-Textiles/v2/issues/33)
* design-order fulfillment status display + stop abandoned-cart email to converted customers ([#443](https://github.com/Jaal-Yantra-Textiles/v2/issues/443)) ([#444](https://github.com/Jaal-Yantra-Textiles/v2/issues/444)) ([06d9800](https://github.com/Jaal-Yantra-Textiles/v2/commit/06d980023edab47974c90bad90be6c5069d1b0f5)), closes [#437](https://github.com/Jaal-Yantra-Textiles/v2/issues/437) [#6](https://github.com/Jaal-Yantra-Textiles/v2/issues/6)
* **visual-flows:** resolve template-string `items` in bulk_update_data ([#446](https://github.com/Jaal-Yantra-Textiles/v2/issues/446)) ([fa0cb34](https://github.com/Jaal-Yantra-Textiles/v2/commit/fa0cb34007879d475737fd619b8eb1da68102d0b))


### Features

* **orders:** [#404](https://github.com/Jaal-Yantra-Textiles/v2/issues/404) PR-C — admin Convert-to-Order + Generate-label UI ([#434](https://github.com/Jaal-Yantra-Textiles/v2/issues/434)) ([5f134d2](https://github.com/Jaal-Yantra-Textiles/v2/commit/5f134d21c5ddba19966ce29fe6fe4474431b5c2d)), closes [#427](https://github.com/Jaal-Yantra-Textiles/v2/issues/427) [#427](https://github.com/Jaal-Yantra-Textiles/v2/issues/427)
* **admin/desk:** [#420](https://github.com/Jaal-Yantra-Textiles/v2/issues/420) follow-up — icons, content-derived names, command palette, more entities ([#462](https://github.com/Jaal-Yantra-Textiles/v2/issues/462)) ([c6c9f2a](https://github.com/Jaal-Yantra-Textiles/v2/commit/c6c9f2a8775cc2cfd87b32915e1a33829d2d9fe5))
* **orders:** [#437](https://github.com/Jaal-Yantra-Textiles/v2/issues/437) — attach existing Shiprocket AWB + fix title-only fulfillment ([#441](https://github.com/Jaal-Yantra-Textiles/v2/issues/441)) ([43dce95](https://github.com/Jaal-Yantra-Textiles/v2/commit/43dce958261dbee5a2053221758b6f247938a8df))
* **visual-flows:** [#459](https://github.com/Jaal-Yantra-Textiles/v2/issues/459) P1 — compile-on-save plan + durable long-running wait ([#463](https://github.com/Jaal-Yantra-Textiles/v2/issues/463)) ([a4904e9](https://github.com/Jaal-Yantra-Textiles/v2/commit/a4904e902586532dbc4d6ec8f9c532862f4e0c83))

# [13.37.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.36.0...v13.37.0) (2026-06-17)


### Bug Fixes

* **social-platforms:** [#427](https://github.com/Jaal-Yantra-Textiles/v2/issues/427) — edit form drops provider-specific api_config values (Shiprocket email) ([#428](https://github.com/Jaal-Yantra-Textiles/v2/issues/428)) ([46de720](https://github.com/Jaal-Yantra-Textiles/v2/commit/46de7207ad7f6d0eb81fd93a3d7273fd3c294290))
* **shipping:** [#427](https://github.com/Jaal-Yantra-Textiles/v2/issues/427) — extract Shiprocket API errors + contact email on pickup register ([#432](https://github.com/Jaal-Yantra-Textiles/v2/issues/432)) ([5a69e69](https://github.com/Jaal-Yantra-Textiles/v2/commit/5a69e692081a71baab62d6b763328bfd97524782))
* **social-platforms:** edit-platform toasts never rendered (wrong toast source) ([#429](https://github.com/Jaal-Yantra-Textiles/v2/issues/429)) ([bdd2542](https://github.com/Jaal-Yantra-Textiles/v2/commit/bdd25426c60979b867e9b54cfd83331c6b155423))


### Features

* **orders:** [#404](https://github.com/Jaal-Yantra-Textiles/v2/issues/404) PR-A — admin "Convert to Order" for design orders ([#431](https://github.com/Jaal-Yantra-Textiles/v2/issues/431)) ([8d55f6c](https://github.com/Jaal-Yantra-Textiles/v2/commit/8d55f6c92d0d9cf848407e434c90646bb73b78d8))
* **orders:** [#404](https://github.com/Jaal-Yantra-Textiles/v2/issues/404) PR-B — Shiprocket fulfillment label off the order ([#433](https://github.com/Jaal-Yantra-Textiles/v2/issues/433)) ([a327db7](https://github.com/Jaal-Yantra-Textiles/v2/commit/a327db733e498a65324334cf9aa680a3a80c7759)), closes [#427](https://github.com/Jaal-Yantra-Textiles/v2/issues/427) [#427](https://github.com/Jaal-Yantra-Textiles/v2/issues/427)

# [13.36.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.35.0...v13.36.0) (2026-06-16)


### Features

* **orders:** [#403](https://github.com/Jaal-Yantra-Textiles/v2/issues/403) — admin work-status surfaces (detail badges + list columns + Orders nav hub) ([#426](https://github.com/Jaal-Yantra-Textiles/v2/issues/426)) ([bfd9386](https://github.com/Jaal-Yantra-Textiles/v2/commit/bfd93868e2a5ee408f5f6765cd9394937d67fe3d)), closes [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342)

# [13.35.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.34.0...v13.35.0) (2026-06-16)


### Bug Fixes

* **visual-flows:** [#424](https://github.com/Jaal-Yantra-Textiles/v2/issues/424) — bind execute_code {{...}} tokens as raw values ([#425](https://github.com/Jaal-Yantra-Textiles/v2/issues/425)) ([88b3219](https://github.com/Jaal-Yantra-Textiles/v2/commit/88b3219c4c2448ed5cb01a97a2f002a6fb4b27b3))


### Features

* **orders:** [#403](https://github.com/Jaal-Yantra-Textiles/v2/issues/403) — kind-aware admin order detail (attach execution links + work-status) ([#422](https://github.com/Jaal-Yantra-Textiles/v2/issues/422)) ([bb339cd](https://github.com/Jaal-Yantra-Textiles/v2/commit/bb339cd1b6fa6e6ff4b05a73bf58e842122e8acb)), closes [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342)
* **orders:** [#403](https://github.com/Jaal-Yantra-Textiles/v2/issues/403) — surface work-status on the admin order LIST ([#423](https://github.com/Jaal-Yantra-Textiles/v2/issues/423)) ([6c08026](https://github.com/Jaal-Yantra-Textiles/v2/commit/6c08026fc83fa6015ec54773c03b7700e8aa8247))

# [13.34.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.33.0...v13.34.0) (2026-06-15)


### Bug Fixes

* **socials:** [#32](https://github.com/Jaal-Yantra-Textiles/v2/issues/32)A — re-encrypt fresh token over stale ciphertext (vflow 401) ([1672320](https://github.com/Jaal-Yantra-Textiles/v2/commit/16723202e214e0c42376a24e27268e4323584943))
* **visual-flows:** [#32](https://github.com/Jaal-Yantra-Textiles/v2/issues/32)B — robust failure alerting (cancelled + engine + no-silent-bail) ([1ae30d3](https://github.com/Jaal-Yantra-Textiles/v2/commit/1ae30d363b9627a7888c1f8d875e12c7713f8f5b)), closes [#26](https://github.com/Jaal-Yantra-Textiles/v2/issues/26)
* **socials:** [#32](https://github.com/Jaal-Yantra-Textiles/v2/issues/32)C — remove backticks from comment inside template literal (build break) ([7fd9e6f](https://github.com/Jaal-Yantra-Textiles/v2/commit/7fd9e6f7c19cab78074c96b4948990340acb09ef)), closes [#408](https://github.com/Jaal-Yantra-Textiles/v2/issues/408)
* **email:** seed visual-flow templates with verified from (no-reply@jaalyantra.com) ([dad0984](https://github.com/Jaal-Yantra-Textiles/v2/commit/dad09840a455b6481dc3db553daaaa70426e4dff))


### Features

* **partner-ui:** "What's new" dashboard changelog carousel ([a553359](https://github.com/Jaal-Yantra-Textiles/v2/commit/a55335982cf2fe67d187f3d05e2d091178ec4f87)), closes [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342)
* **shipping:** [#31](https://github.com/Jaal-Yantra-Textiles/v2/issues/31) — migrate partner fulfilment routes onto resolveShippingProvider ([deedaa2](https://github.com/Jaal-Yantra-Textiles/v2/commit/deedaa21dcbd5e41bf644cf6478fc17e0954cd75))
* **shipping:** [#31](https://github.com/Jaal-Yantra-Textiles/v2/issues/31) — pluggable shipping-provider interface + Shiprocket (spike) ([1eaa1f3](https://github.com/Jaal-Yantra-Textiles/v2/commit/1eaa1f38792f4c224932700681d544b4b76f8b78))
* **shipping:** [#31](https://github.com/Jaal-Yantra-Textiles/v2/issues/31) — register Shiprocket fulfillment provider + auto-register pickup on store create ([001872a](https://github.com/Jaal-Yantra-Textiles/v2/commit/001872aae207ede77ea21693b57a13ad8f002547)), closes [#416](https://github.com/Jaal-Yantra-Textiles/v2/issues/416)
* **admin:** [#31](https://github.com/Jaal-Yantra-Textiles/v2/issues/31) — Shiprocket pickup opt-in widget on stock-location detail ([9ba8fa3](https://github.com/Jaal-Yantra-Textiles/v2/commit/9ba8fa319cfe98f4b43946771130e6edab5e007c))
* **shipping:** [#31](https://github.com/Jaal-Yantra-Textiles/v2/issues/31) — Shiprocket pickup-location registration + backfill ([6bff743](https://github.com/Jaal-Yantra-Textiles/v2/commit/6bff743abf613c25fd92b8a00e5e7a02436d95cb))
* **socials:** [#32](https://github.com/Jaal-Yantra-Textiles/v2/issues/32)A — redact secrets from social-platforms API, MFA-gated reveal ([d0f89f6](https://github.com/Jaal-Yantra-Textiles/v2/commit/d0f89f60878ef59d62681bf93279104b5328ed48))
* **visual-flows:** [#418](https://github.com/Jaal-Yantra-Textiles/v2/issues/418) — gate flow-start email behind per-flow toggle ([#419](https://github.com/Jaal-Yantra-Textiles/v2/issues/419)) ([ebb9e4b](https://github.com/Jaal-Yantra-Textiles/v2/commit/ebb9e4bf5c25d2fddf20c4a8b2de6a6198d30a1c))
* **partner-ui:** record real action GIFs for the What's-new carousel ([8599fad](https://github.com/Jaal-Yantra-Textiles/v2/commit/8599fad168a6e0a8f7304ffad6fbce8b7e4f73c1))

# [13.33.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.32.0...v13.33.0) (2026-06-15)


### Bug Fixes

* **admin:** design detail 500 — customer.* → customers.* in DESIGN_DETAIL_FIELDS ([#397](https://github.com/Jaal-Yantra-Textiles/v2/issues/397)) ([5bdeb37](https://github.com/Jaal-Yantra-Textiles/v2/commit/5bdeb372adc9e1693e20e1d3e443abb16c1e9773))
* **admin:** design detail returns only id + relations — refetchDesign drops base columns ([#399](https://github.com/Jaal-Yantra-Textiles/v2/issues/399)) ([754a43f](https://github.com/Jaal-Yantra-Textiles/v2/commit/754a43f46dec5e845d7188602f103013d1a8c706)), closes [#397](https://github.com/Jaal-Yantra-Textiles/v2/issues/397)


### Features

* **orders:** [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342) PR-D — concurrency hardening (locking + Redis provider) ([#395](https://github.com/Jaal-Yantra-Textiles/v2/issues/395)) ([1ef9543](https://github.com/Jaal-Yantra-Textiles/v2/commit/1ef954378e2682aad12baea015c752c388a61bb1))
* **orders:** [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342) PR-E Chunk 9 — backfill order↔execution links (script) ([#396](https://github.com/Jaal-Yantra-Textiles/v2/issues/396)) ([e9c5be0](https://github.com/Jaal-Yantra-Textiles/v2/commit/e9c5be099167344b9e4583ac3c13fa3635942ff7))
* **orders:** [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342) PR-F Chunk 9b-expand — unified_order_status sidecar column ([#398](https://github.com/Jaal-Yantra-Textiles/v2/issues/398)) ([9561a11](https://github.com/Jaal-Yantra-Textiles/v2/commit/9561a1104f4183f11d2a07544d26b276f99c4e7d))

# [13.32.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.31.0...v13.32.0) (2026-06-13)


### Features

* **orders:** [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342) PR-C Chunk 6 — retire metadata.kind + unified_order_id (links authoritative) ([#394](https://github.com/Jaal-Yantra-Textiles/v2/issues/394)) ([1516f29](https://github.com/Jaal-Yantra-Textiles/v2/commit/1516f29142be82a5d5e91d1d9361427d7ca353c7))

# [13.31.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.30.0...v13.31.0) (2026-06-13)


### Features

* **orders:** [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342) PR-B — unified surfacing (admin retail filter + partner panels) ([#393](https://github.com/Jaal-Yantra-Textiles/v2/issues/393)) ([c040598](https://github.com/Jaal-Yantra-Textiles/v2/commit/c04059815a15b029cfe823039703f89d05c58cf9))

# [13.30.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.29.0...v13.30.0) (2026-06-13)


### Features

* **orders:** [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342) PR-A — D5 link adoption (define → write → read) ([#392](https://github.com/Jaal-Yantra-Textiles/v2/issues/392)) ([c4d0346](https://github.com/Jaal-Yantra-Textiles/v2/commit/c4d03469a26f7cbacebf3ed911df374ebaa0884b))
* **orders:** [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342) T3.2 — dual-write unified core order for production runs ([#391](https://github.com/Jaal-Yantra-Textiles/v2/issues/391)) ([79fa85c](https://github.com/Jaal-Yantra-Textiles/v2/commit/79fa85c1eaea823ea44c1084c1072583a8df1790))

# [13.29.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.28.0...v13.29.0) (2026-06-12)


### Bug Fixes

* **342:** rescue post-merge commits — "partial" vocabulary + quantity_delta decimal fix ([#390](https://github.com/Jaal-Yantra-Textiles/v2/issues/390)) ([22ba25f](https://github.com/Jaal-Yantra-Textiles/v2/commit/22ba25ffc408283034c37520f44d0deed47cbac5)), closes [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342)


### Features

* **orders:** [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342) T3.1 — mirror legacy status onto unified order ([#389](https://github.com/Jaal-Yantra-Textiles/v2/issues/389)) ([285003a](https://github.com/Jaal-Yantra-Textiles/v2/commit/285003a5978b0acb15b0f81e2e52a14e49752eff))

# [13.28.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.27.0...v13.28.0) (2026-06-12)


### Bug Fixes

* **storefront:** derive base URL from Vercel env instead of localhost ([b99cc90](https://github.com/Jaal-Yantra-Textiles/v2/commit/b99cc9003b8626ad8826de974199fe330e6c9e20))
* **designs:** link designs to orders on purchase (roadmap [#29](https://github.com/Jaal-Yantra-Textiles/v2/issues/29)) ([5026753](https://github.com/Jaal-Yantra-Textiles/v2/commit/5026753f932e715cb018c8d5cdfba73583c47dc4)), closes [#381](https://github.com/Jaal-Yantra-Textiles/v2/issues/381)
* **storefront:** render gallery images in a client component ([3a02358](https://github.com/Jaal-Yantra-Textiles/v2/commit/3a0235802572427d664f7ce82b6d7b667122739d))
* **designs:** repair the 6 long-failing designs-api tests ([874f302](https://github.com/Jaal-Yantra-Textiles/v2/commit/874f302be622d8ed97e56ecebc42be5a7e4fbf1a))
* **web-media:** resolve album_id as a public folder when no album matches ([0ba935a](https://github.com/Jaal-Yantra-Textiles/v2/commit/0ba935a3fa48c2d5f4d1e11cf912eb9087bdfe50)), closes [#22](https://github.com/Jaal-Yantra-Textiles/v2/issues/22) [#334](https://github.com/Jaal-Yantra-Textiles/v2/issues/334)
* **api:** stop narrowing admin auth — restore API-key access on 11 routes ([892baba](https://github.com/Jaal-Yantra-Textiles/v2/commit/892baba4e1132c4d0cf1ba4061543b8a5ccc52ab))


### Features

* **orders:** [#342](https://github.com/Jaal-Yantra-Textiles/v2/issues/342) T2 — dual-write unified core order for inventory orders ([#387](https://github.com/Jaal-Yantra-Textiles/v2/issues/387)) ([9ac7810](https://github.com/Jaal-Yantra-Textiles/v2/commit/9ac7810f10e8da2da22fd65bd166f264666fff42))
* **storefront:** /gallery page rendering the open-archive paintings ([6c24d46](https://github.com/Jaal-Yantra-Textiles/v2/commit/6c24d4645454c9a5c83ac72e6b29b744dd86d36d)), closes [#369](https://github.com/Jaal-Yantra-Textiles/v2/issues/369)
* **partner:** attach custom domains as www+apex pairs (roadmap [#17](https://github.com/Jaal-Yantra-Textiles/v2/issues/17)) ([e808709](https://github.com/Jaal-Yantra-Textiles/v2/commit/e808709c610a80d6fba34995dc5e8c8a886a0960))
* **storefront:** credit the New York Gallery open archive on /gallery ([db81e38](https://github.com/Jaal-Yantra-Textiles/v2/commit/db81e38fe729d2c3c5fb704895d81b3e35c737ef))
* **scripts:** one-off to pin NEXT_PUBLIC_BASE_URL on provisioned storefronts ([c628f69](https://github.com/Jaal-Yantra-Textiles/v2/commit/c628f699f872a20fe5228330f41b00392b817fc9)), closes [#374](https://github.com/Jaal-Yantra-Textiles/v2/issues/374)

# [13.27.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.26.3...v13.27.0) (2026-06-10)


### Features

* **production-runs:** centralize run transitions in ProductionPolicyService ([75120d2](https://github.com/Jaal-Yantra-Textiles/v2/commit/75120d2921369fec4bb43883e5d7443190ecc112))

## [13.26.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.26.2...v13.26.3) (2026-06-09)

## [13.26.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.26.1...v13.26.2) (2026-06-08)

## [13.26.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.26.0...v13.26.1) (2026-06-08)


### Bug Fixes

* **partner:** guard v1 /complete on cancelled assignment; drop dead v1 UI; cover v2 run guard ([4f86ff3](https://github.com/Jaal-Yantra-Textiles/v2/commit/4f86ff35d1aa7eff49f0678e23abd8b22886252c)), closes [#1](https://github.com/Jaal-Yantra-Textiles/v2/issues/1) [#7](https://github.com/Jaal-Yantra-Textiles/v2/issues/7) [#3](https://github.com/Jaal-Yantra-Textiles/v2/issues/3)

# [13.26.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.25.0...v13.26.0) (2026-06-07)


### Bug Fixes

* **partner:** cancelled assignment no longer pins a re-assigned design to 'cancelled' ([a8912e7](https://github.com/Jaal-Yantra-Textiles/v2/commit/a8912e71b92e15feb2b13817900684f472f9d93a))
* cancelling a partner assignment also cancels the partner's active runs ([700615c](https://github.com/Jaal-Yantra-Textiles/v2/commit/700615c6d2bb8c4c5840623c542be9345c34e3e6))
* **partner-ui:** convert 3 inline-edit forms to side drawers ([#330](https://github.com/Jaal-Yantra-Textiles/v2/issues/330)) ([6b59e06](https://github.com/Jaal-Yantra-Textiles/v2/commit/6b59e06acb940187c32ef5f47cb8b0aa8b23540e)), closes [#2](https://github.com/Jaal-Yantra-Textiles/v2/issues/2)
* **admin:** convert 3 more inline-edit forms to drawers ([#330](https://github.com/Jaal-Yantra-Textiles/v2/issues/330)) ([524e22b](https://github.com/Jaal-Yantra-Textiles/v2/commit/524e22b4db8dfd8e41d573cde63e4145418f95e6)), closes [#2](https://github.com/Jaal-Yantra-Textiles/v2/issues/2)
* **partner-ui:** design-production-section finish/complete → drawer + focus modal ([#330](https://github.com/Jaal-Yantra-Textiles/v2/issues/330)) ([459f9a3](https://github.com/Jaal-Yantra-Textiles/v2/commit/459f9a380029eaf9c001df3faaecd4030f39cd25)), closes [#2](https://github.com/Jaal-Yantra-Textiles/v2/issues/2)
* **admin:** drop duplicate header in external-platform edit drawer ([731ffd8](https://github.com/Jaal-Yantra-Textiles/v2/commit/731ffd8e34012d16774b7ea9f4d42f37a196fc3a)), closes [#2](https://github.com/Jaal-Yantra-Textiles/v2/issues/2)
* **admin:** partner General section → read view + edit drawer ([#330](https://github.com/Jaal-Yantra-Textiles/v2/issues/330)) ([bf43445](https://github.com/Jaal-Yantra-Textiles/v2/commit/bf43445cbc3fc521908cf78a579e0b43f067dabb)), closes [#2](https://github.com/Jaal-Yantra-Textiles/v2/issues/2)
* **admin:** port Material Usage log form to a side drawer ([#330](https://github.com/Jaal-Yantra-Textiles/v2/issues/330)) ([35182d8](https://github.com/Jaal-Yantra-Textiles/v2/commit/35182d84fed44ed7f6304d64c5fe3ee4a188d5b4)), closes [#2](https://github.com/Jaal-Yantra-Textiles/v2/issues/2)
* **partner-ui:** remove Design ID row from design General section ([84225c7](https://github.com/Jaal-Yantra-Textiles/v2/commit/84225c781133fbfa4e389a79720d3438651d7c71))


### Features

* **admin:** design-detail production-runs summary card + nested page ([#8](https://github.com/Jaal-Yantra-Textiles/v2/issues/8)) ([3e52886](https://github.com/Jaal-Yantra-Textiles/v2/commit/3e5288646d5c9b9ba39e3c34759eb3cfc5c0879e))
* **admin:** design-detail Tasks + Partners summary cards + nested pages ([#8](https://github.com/Jaal-Yantra-Textiles/v2/issues/8)) ([1d632ee](https://github.com/Jaal-Yantra-Textiles/v2/commit/1d632eedf5eeefe1b4765362eb6a13f0bb3f23f3))

# [13.25.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.24.0...v13.25.0) (2026-06-07)


### Bug Fixes

* **partner-ui:** BOM crash on object raw_materials + design UX touches ([8bbb307](https://github.com/Jaal-Yantra-Textiles/v2/commit/8bbb307d194739a0ab07ea4133395e7d48bbed4b))
* **production-runs:** complete parent run even without lifecycle txn ([20dd1c4](https://github.com/Jaal-Yantra-Textiles/v2/commit/20dd1c4d0dcf9d940133598bc9b8de5ba0d97d40))
* **partner-designs:** order list by assignment date, newest first ([6bac079](https://github.com/Jaal-Yantra-Textiles/v2/commit/6bac079550011e3eea2c5bbc0626bc44b9ad49d0))
* **admin:** partial server-side search on raw-material categories ([#1](https://github.com/Jaal-Yantra-Textiles/v2/issues/1)) ([3933688](https://github.com/Jaal-Yantra-Textiles/v2/commit/3933688ace52a0013c564467085439c61a1f2582))
* **admin,partner-ui:** raw-material category dropdown clip + analytics nav ([a85d84d](https://github.com/Jaal-Yantra-Textiles/v2/commit/a85d84d722d7f96f07d254e3d973720ab207aa55)), closes [#1](https://github.com/Jaal-Yantra-Textiles/v2/issues/1) [#3](https://github.com/Jaal-Yantra-Textiles/v2/issues/3)
* **admin:** rebuild raw-material category picker on ariakit Combobox ([#1](https://github.com/Jaal-Yantra-Textiles/v2/issues/1)) ([30f29ba](https://github.com/Jaal-Yantra-Textiles/v2/commit/30f29bac76d80a5590e8d92b9583223e537cf106))
* **partner-ui:** use PlaySolid icon (Play not exported by @medusajs/icons) ([3d0fe06](https://github.com/Jaal-Yantra-Textiles/v2/commit/3d0fe060130e0e9707bd4d5e1898bd7815d61cf8)), closes [#323](https://github.com/Jaal-Yantra-Textiles/v2/issues/323)


### Features

* **partner-ui:** design cost panel (roadmap [#6](https://github.com/Jaal-Yantra-Textiles/v2/issues/6) Phase 3 UI) ([cac2cb2](https://github.com/Jaal-Yantra-Textiles/v2/commit/cac2cb29ab46d9c4a6edb65c08b11b63cca3d898))
* **partner-ui:** design create/edit/delete (roadmap [#6](https://github.com/Jaal-Yantra-Textiles/v2/issues/6) Phase 1 UI) ([6272dea](https://github.com/Jaal-Yantra-Textiles/v2/commit/6272dea4deda52588d9506d158802d3524a531f2))
* **partner-ui:** design inventory BOM with SKU + material media (P2 UI) ([a01aa87](https://github.com/Jaal-Yantra-Textiles/v2/commit/a01aa872f98f0b6eae81358778d7d09fb7361f6a))
* **partner-ui:** design self-serve UX fixes — owned designs, raw-material picker, skeletons, command header ([9452143](https://github.com/Jaal-Yantra-Textiles/v2/commit/94521439f60f705e4351beac59938e3ad155080a))
* **partner-ui:** run cost-summary panel (roadmap [#6](https://github.com/Jaal-Yantra-Textiles/v2/issues/6) Phase 5 UI) ([d783cc6](https://github.com/Jaal-Yantra-Textiles/v2/commit/d783cc66b8afc98aa8afa14bf5dc9c0fd83d1959))
* **partner-ui:** start-production run create (roadmap [#6](https://github.com/Jaal-Yantra-Textiles/v2/issues/6) Phase 4 UI) ([88afbe3](https://github.com/Jaal-Yantra-Textiles/v2/commit/88afbe329d7c190f4b5095c7bec554501b14ce99))
* **admin:** warn when assigning a partner with no WhatsApp contact ([#335](https://github.com/Jaal-Yantra-Textiles/v2/issues/335)) ([3119738](https://github.com/Jaal-Yantra-Textiles/v2/commit/311973847b617bb6554cca8aea9a832c3c10c49f)), closes [#25](https://github.com/Jaal-Yantra-Textiles/v2/issues/25)

# [13.24.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.23.1...v13.24.0) (2026-06-05)


### Bug Fixes

* **build:** annotate container.resolve() results as any to fix CI build ([042100b](https://github.com/Jaal-Yantra-Textiles/v2/commit/042100b34e8b5a671beb3f36c791ee8e4c4eaa15))
* **tax:** backfill classify dry-run is actually dry + correct partner scope ([c9ca141](https://github.com/Jaal-Yantra-Textiles/v2/commit/c9ca141d9ef37aa105fb5a21cb54faba7e345f26)), closes [#5](https://github.com/Jaal-Yantra-Textiles/v2/issues/5)


### Features

* **designs:** partner cost estimation (roadmap [#6](https://github.com/Jaal-Yantra-Textiles/v2/issues/6) Phase 3) ([a01bd92](https://github.com/Jaal-Yantra-Textiles/v2/commit/a01bd92900a524b236e6b20a9acfb7be291ee428))
* **designs:** partner design ↔ inventory BOM (roadmap [#6](https://github.com/Jaal-Yantra-Textiles/v2/issues/6) Phase 2) ([ac462da](https://github.com/Jaal-Yantra-Textiles/v2/commit/ac462da9c0b54700bad100d7195bb8fe5b031dde))
* **production-runs:** partner run cost-summary, admin parity (roadmap [#6](https://github.com/Jaal-Yantra-Textiles/v2/issues/6) P5) ([9f8e3a3](https://github.com/Jaal-Yantra-Textiles/v2/commit/9f8e3a3885e899bd7d0044cfb7eba699ff17ae7e))
* **production-runs:** partner-originated self-approved runs (roadmap [#6](https://github.com/Jaal-Yantra-Textiles/v2/issues/6) P4) ([18ddc12](https://github.com/Jaal-Yantra-Textiles/v2/commit/18ddc1260e316bd71e0dceb0b34cca0469b84177))

## [13.23.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.23.0...v13.23.1) (2026-06-05)


### Bug Fixes

* **consumption-log:** add missing production_run_id column (repair) ([f95acd5](https://github.com/Jaal-Yantra-Textiles/v2/commit/f95acd5cc747ffbd368de16c2c5964855f7e4cd9))

# [13.23.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.22.0...v13.23.0) (2026-06-05)


### Features

* **designs:** partner-owned design CRUD, isolated (roadmap [#6](https://github.com/Jaal-Yantra-Textiles/v2/issues/6) P1) ([93faf25](https://github.com/Jaal-Yantra-Textiles/v2/commit/93faf25707607b969b3e5dc3fb223a6454833115))

# [13.22.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.21.0...v13.22.0) (2026-06-05)


### Features

* **tax:** audit script + e2e test for partner tax coverage ([02c3fbd](https://github.com/Jaal-Yantra-Textiles/v2/commit/02c3fbd48ffae8ba4333d1042e306ea0008497b2)), closes [#261](https://github.com/Jaal-Yantra-Textiles/v2/issues/261)
* **tax:** auto-classify products by INR price for the IN GST split ([4eaabc2](https://github.com/Jaal-Yantra-Textiles/v2/commit/4eaabc2579b1e7d3e490aaa8a7e91896e94cd9e0))
* **tax:** document IN two-tier GST + flag IN-covering partners in audit ([b2f05d0](https://github.com/Jaal-Yantra-Textiles/v2/commit/b2f05d0d36194630613d1c921e223db128242da3)), closes [#5](https://github.com/Jaal-Yantra-Textiles/v2/issues/5)
* **visual-flows:** emit started + failed lifecycle events + admin email ([67a9bb0](https://github.com/Jaal-Yantra-Textiles/v2/commit/67a9bb01ce1842b12b8ed62ba8c619ccc2638af1))

# [13.21.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.20.0...v13.21.0) (2026-06-04)


### Bug Fixes

* **production-runs:** accept template_names=null on assignments ([66c4eea](https://github.com/Jaal-Yantra-Textiles/v2/commit/66c4eea78d516322834b1df0456124c603b3fa58))
* **production-runs:** drop explicit auth on cancel route ([201100c](https://github.com/Jaal-Yantra-Textiles/v2/commit/201100c5d2fe672063dcbd32af88b6fb313d67d6))
* **whatsapp:** only forward header_image_url to templates with IMAGE header ([68d0a89](https://github.com/Jaal-Yantra-Textiles/v2/commit/68d0a8902f9347f90260a36ea57d5d7227a741ac))
* **whatsapp:** runtime fallback URL for IMAGE-header templates ([93ab127](https://github.com/Jaal-Yantra-Textiles/v2/commit/93ab1277234a3e8b62fca2c35c99580a364d648f))
* **admin:** skip redundant sendMutation when per-assignment templates used ([cac75bc](https://github.com/Jaal-Yantra-Textiles/v2/commit/cac75bcc6125d4f44a7dda1f0538971b37e08214))
* **whatsapp:** use a reachable brand asset as IMAGE-header fallback ([06786c3](https://github.com/Jaal-Yantra-Textiles/v2/commit/06786c30affa2228c080f636e00aa3e5b1c7446d))


### Features

* **production-runs:** auto-link partners to design on assignment ([b31f093](https://github.com/Jaal-Yantra-Textiles/v2/commit/b31f09351a0ccab9684757145e731098abcf2b0f))

# [13.20.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.19.2...v13.20.0) (2026-06-03)


### Features

* **admin:** region partner-coverage widget + share-to-all endpoint ([590c87d](https://github.com/Jaal-Yantra-Textiles/v2/commit/590c87d793fd95b32e7c1ea18c1f0731cbeb7b37))
* **regions:** subscriber propagates new regions to all partners ([6172650](https://github.com/Jaal-Yantra-Textiles/v2/commit/6172650df40cdcb1867e4601ab3b3f09ac81f5b4))

## [13.19.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.19.1...v13.19.2) (2026-06-02)


### Bug Fixes

* **backfill:** pivot fanout script via sales_channel entity ([98f8b9c](https://github.com/Jaal-Yantra-Textiles/v2/commit/98f8b9c9d8c2ab4f4c54b00e2541ac8424cd3c05)), closes [#306](https://github.com/Jaal-Yantra-Textiles/v2/issues/306)

## [13.19.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.19.0...v13.19.1) (2026-06-02)


### Bug Fixes

* **backfill:** fanout script multi-hop sales_channels filter ([43e7321](https://github.com/Jaal-Yantra-Textiles/v2/commit/43e7321919c676767ad96914a6f2c74812958bca))

# [13.19.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.18.0...v13.19.0) (2026-06-02)


### Features

* **ci:** build-only workflow_dispatch + guard :latest on main ([938e788](https://github.com/Jaal-Yantra-Textiles/v2/commit/938e788ceb8be040c3d102fd90a64bf2d63fb61b))
* **backfill:** cross-product all partners × all admin regions ([c907a7c](https://github.com/Jaal-Yantra-Textiles/v2/commit/c907a7ca1b220dcdc268e748a6b1c880ffb7ac47))
* **backfill:** replay FX fanout across existing variant prices ([13de08a](https://github.com/Jaal-Yantra-Textiles/v2/commit/13de08ad0890f2ca30823573441ef4cd9dc914d1))
* **ops:** run-backfill.sh IMAGE_TAG override ([c43f09e](https://github.com/Jaal-Yantra-Textiles/v2/commit/c43f09e4b909521e591da36623c38fc51a7bcfdd))

# [13.18.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.17.1...v13.18.0) (2026-06-01)


### Features

* **whatsapp:** W5 Confirm/Cancel + 24h window guard + language persist ([9522e9f](https://github.com/Jaal-Yantra-Textiles/v2/commit/9522e9f97a80fc9d170673486d582199dd515c71))

## [13.17.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.17.0...v13.17.1) (2026-05-31)


### Bug Fixes

* **whatsapp:** single reply for product-create + absolute admin URL ([f3a466b](https://github.com/Jaal-Yantra-Textiles/v2/commit/f3a466bfc5479eea528ccaa1f054d1bc8bf92ef9))

# [13.17.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.16.0...v13.17.0) (2026-05-31)


### Bug Fixes

* **visual-flows:** migration 20260531 preserves generate_partner_deeplink ([f96ece2](https://github.com/Jaal-Yantra-Textiles/v2/commit/f96ece2567e3f239723b349a67b0fee2049d00f1)), closes [#298](https://github.com/Jaal-Yantra-Textiles/v2/issues/298)


### Features

* **whatsapp:** accept document type in product-create flow + roadmap items ([f880165](https://github.com/Jaal-Yantra-Textiles/v2/commit/f8801651b6be9a00cd289d61532a5527927bdbc5)), closes [#21](https://github.com/Jaal-Yantra-Textiles/v2/issues/21) [#22](https://github.com/Jaal-Yantra-Textiles/v2/issues/22) [#23](https://github.com/Jaal-Yantra-Textiles/v2/issues/23)
* **whatsapp:** createDraftProductFromExtractionWorkflow (W2) ([ad7af96](https://github.com/Jaal-Yantra-Textiles/v2/commit/ad7af96339895e495b40d71f71ef94eb9941a879))

# [13.16.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.15.0...v13.16.0) (2026-05-31)


### Bug Fixes

* **visual-flows:** add ai_extract_platform to operation_type enum + migration ([127b237](https://github.com/Jaal-Yantra-Textiles/v2/commit/127b237beb1e801b7746f4609655db51ce67d97f)), closes [#297](https://github.com/Jaal-Yantra-Textiles/v2/issues/297)
* **scripts:** seed-partner-page-fixtures uses correct workflow result shape ([f78e07d](https://github.com/Jaal-Yantra-Textiles/v2/commit/f78e07dac001089833e002e44ce8a663dbd393b7)), closes [#291](https://github.com/Jaal-Yantra-Textiles/v2/issues/291) [#291](https://github.com/Jaal-Yantra-Textiles/v2/issues/291) [#294](https://github.com/Jaal-Yantra-Textiles/v2/issues/294) [#295](https://github.com/Jaal-Yantra-Textiles/v2/issues/295)


### Features

* **whatsapp:** emit whatsapp.message_received event from webhook (W3) ([4444d34](https://github.com/Jaal-Yantra-Textiles/v2/commit/4444d3479d3f82c834f974708b1f35cfd9f0a5a0))
* **visual-flows:** platform-aware ai_extract_platform operation ([f89994c](https://github.com/Jaal-Yantra-Textiles/v2/commit/f89994cf5d9f758fde1593fe4a8c4c57a5fa6fa4))
* **whatsapp:** seed Partner WhatsApp Product Create visual flow (W4) ([319551f](https://github.com/Jaal-Yantra-Textiles/v2/commit/319551fe530c7ce67f26a9fd1dba61e481452b4d))

# [13.15.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.14.0...v13.15.0) (2026-05-27)


### Bug Fixes

* **chat:** declare AI SDK extra fields explicitly (Medusa forces .strict) ([0bf1c92](https://github.com/Jaal-Yantra-Textiles/v2/commit/0bf1c920338d08d4ba8e43363de30320e6b77b35)), closes [#289](https://github.com/Jaal-Yantra-Textiles/v2/issues/289)
* **storefront-chat:** passthrough validator + full-width input + z + focus ([f0787e4](https://github.com/Jaal-Yantra-Textiles/v2/commit/f0787e4d1d871905789b45723597804594a02291))
* **pages:** published_at silently overwritten + draft pages stamped ([fbaaaad](https://github.com/Jaal-Yantra-Textiles/v2/commit/fbaaaadad16a127acef41e6d4982178e298453ed)), closes [#1](https://github.com/Jaal-Yantra-Textiles/v2/issues/1)
* **blocks:** PUT response returned wrong block (same shape as [#285](https://github.com/Jaal-Yantra-Textiles/v2/issues/285)) ([b88dde3](https://github.com/Jaal-Yantra-Textiles/v2/commit/b88dde37b8dd1b63f5a65dc52d74f36707e3ecc4))
* **pages:** TS overload mismatch on createPages (published_at coercion) ([3d4980b](https://github.com/Jaal-Yantra-Textiles/v2/commit/3d4980bcaf085c6815d37c8630d48b2aa29dffe3))


### Features

* **marketing:** add intent + traffic to /marketing/metrics ([4bf4784](https://github.com/Jaal-Yantra-Textiles/v2/commit/4bf47840a89c9d6a68feaf6798457ab88b51482f)), closes [#284](https://github.com/Jaal-Yantra-Textiles/v2/issues/284)

# [13.14.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.13.0...v13.14.0) (2026-05-27)


### Bug Fixes

* **stats:** blog injector + REST endpoint share public/exclude rules ([e076b3b](https://github.com/Jaal-Yantra-Textiles/v2/commit/e076b3b0d6972df999ab4489d18e1215b57d2dff)), closes [#281](https://github.com/Jaal-Yantra-Textiles/v2/issues/281)
* **marketing:** classify live brands by storefront, not workspace_type ([#276](https://github.com/Jaal-Yantra-Textiles/v2/issues/276)) ([550ee6f](https://github.com/Jaal-Yantra-Textiles/v2/commit/550ee6f293582d04fd4895d536aca7dea1ebb2f9))
* **stats:** drop public-gate on blog injector (admin authoring is the auth) ([39f0ecd](https://github.com/Jaal-Yantra-Textiles/v2/commit/39f0ecd59d52d09bd105e5f56e52903e6311d309)), closes [#281](https://github.com/Jaal-Yantra-Textiles/v2/issues/281)
* **fx:** real fanout trigger + ui badge + delete-fx-meta auth + scoping ([#271](https://github.com/Jaal-Yantra-Textiles/v2/issues/271)) ([9234ba0](https://github.com/Jaal-Yantra-Textiles/v2/commit/9234ba09f81f4a5fc9f0f790404eb9a1f8783333)), closes [#269](https://github.com/Jaal-Yantra-Textiles/v2/issues/269)
* **partner-api:** restore validateAndTransformQuery on region routes ([#278](https://github.com/Jaal-Yantra-Textiles/v2/issues/278)) ([477e1e9](https://github.com/Jaal-Yantra-Textiles/v2/commit/477e1e94ad496ee34a355b103150b4699eeda8b1)), closes [#271](https://github.com/Jaal-Yantra-Textiles/v2/issues/271)


### Features

* **theme:** accept text_color on trust_banner + banner ([09620a0](https://github.com/Jaal-Yantra-Textiles/v2/commit/09620a05b1a5be1088c5a04c039aeaf1c4988fb1))
* **fx:** daily re-rate auto-converted prices workflow + visual flow (G5) ([#272](https://github.com/Jaal-Yantra-Textiles/v2/issues/272)) ([1116c74](https://github.com/Jaal-Yantra-Textiles/v2/commit/1116c74c3cabd34aebb2a09f5ee095d8a1e8a9ab))
* **stats:** pagination + column include/exclude on panels ([8885f71](https://github.com/Jaal-Yantra-Textiles/v2/commit/8885f7112683d0feae05e0c3cd2e181ed9a420d7))
* **web:** public contact endpoint for atlas map ([#275](https://github.com/Jaal-Yantra-Textiles/v2/issues/275)) ([7a41230](https://github.com/Jaal-Yantra-Textiles/v2/commit/7a41230d9d016d9bcc88e93fedd7ad21b9bc6d2f))
* **web:** public GET /web/stats/panels/:id/data for blog embeds ([7531017](https://github.com/Jaal-Yantra-Textiles/v2/commit/75310174cb72ed27ed92a80efe9ef111070e5eb4))
* **partners:** revalidate storefront cache on theme update ([3c59edd](https://github.com/Jaal-Yantra-Textiles/v2/commit/3c59edd5dcf814188ca1ddda13ef4aca4bf79385))
* **fx:** storefront RegionNotServedFallback + contact endpoint (PR H) ([#273](https://github.com/Jaal-Yantra-Textiles/v2/issues/273)) ([d2b289a](https://github.com/Jaal-Yantra-Textiles/v2/commit/d2b289ae5bf77ada0375781e05b809d91d2db3e5))

# [13.13.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.12.1...v13.13.0) (2026-05-26)


### Bug Fixes

* **fx:** replace price.metadata stuffing with fx_price_meta link table ([#269](https://github.com/Jaal-Yantra-Textiles/v2/issues/269)) ([7867aa0](https://github.com/Jaal-Yantra-Textiles/v2/commit/7867aa03a89b8721a1318f444783f7db402bb682))


### Features

* **fx:** fanout subscriber + workflow on variant price create (PR G3) ([#265](https://github.com/Jaal-Yantra-Textiles/v2/issues/265)) ([d0590dd](https://github.com/Jaal-Yantra-Textiles/v2/commit/d0590dd3d1b13254e41ecb82a3f29e949e58ae3b))
* **fx:** partner-ui FX badge on auto-converted price cells (G4a) ([#268](https://github.com/Jaal-Yantra-Textiles/v2/issues/268)) ([e0a496a](https://github.com/Jaal-Yantra-Textiles/v2/commit/e0a496a783440b05faf177b0e20c0aa4b4665125))
* **fx:** partner-ui strip-on-edit + store auto-convert toggle (G4b) ([#270](https://github.com/Jaal-Yantra-Textiles/v2/issues/270)) ([4691e1a](https://github.com/Jaal-Yantra-Textiles/v2/commit/4691e1ac93aba7cf2c20004d440f0c49f3211d62)), closes [#269](https://github.com/Jaal-Yantra-Textiles/v2/issues/269) [#269](https://github.com/Jaal-Yantra-Textiles/v2/issues/269) [post-#269](https://github.com/post-/issues/269)

## [13.12.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.12.0...v13.12.1) (2026-05-26)


### Bug Fixes

* **prod-config:** register fx_rates module in medusa-config.prod.ts ([#266](https://github.com/Jaal-Yantra-Textiles/v2/issues/266)) ([afad332](https://github.com/Jaal-Yantra-Textiles/v2/commit/afad3323a34f60f3c784f9545572a32cfce65771)), closes [#263](https://github.com/Jaal-Yantra-Textiles/v2/issues/263)

# [13.12.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.11.1...v13.12.0) (2026-05-26)


### Features

* **fx:** new fx_rates module + open.er-api.com fetcher + seed script (PR G1) ([398d435](https://github.com/Jaal-Yantra-Textiles/v2/commit/398d4354960c1811fb1a1a392fce507389913b6d)), closes [#262](https://github.com/Jaal-Yantra-Textiles/v2/issues/262) [#259](https://github.com/Jaal-Yantra-Textiles/v2/issues/259)
* **fx:** refresh-fx-rates workflow + daily visual flow seed (PR G2) ([98c605e](https://github.com/Jaal-Yantra-Textiles/v2/commit/98c605e0e7dc79b50ffae382a61c68d118012b74)), closes [#259](https://github.com/Jaal-Yantra-Textiles/v2/issues/259)

## [13.11.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.11.0...v13.11.1) (2026-05-25)


### Bug Fixes

* **scripts:** backfills + tax-seed honor DRY_RUN env var (not just --dry-run arg) ([edfbbc8](https://github.com/Jaal-Yantra-Textiles/v2/commit/edfbbc8d938cc1dc79f56fbae49b2658419c8647)), closes [#259](https://github.com/Jaal-Yantra-Textiles/v2/issues/259) [#261](https://github.com/Jaal-Yantra-Textiles/v2/issues/261)

# [13.11.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.10.2...v13.11.0) (2026-05-25)


### Bug Fixes

* **stores:** createRegionStep matches by country AND currency ([3e2db0c](https://github.com/Jaal-Yantra-Textiles/v2/commit/3e2db0ce3847b1f32cdb21a75eedbeca887996a3)), closes [#257](https://github.com/Jaal-Yantra-Textiles/v2/issues/257) [#257](https://github.com/Jaal-Yantra-Textiles/v2/issues/257)
* **partner-api:** refuse clone-on-write when shared region has countries ([eeba41a](https://github.com/Jaal-Yantra-Textiles/v2/commit/eeba41a2d5b558da4135f9b9c1098e8c116db95f))
* **partner-ui:** region + tax-region hooks actually send query params ([55a7fef](https://github.com/Jaal-Yantra-Textiles/v2/commit/55a7fef0cf68566a3c57870d8110b2ecba44a698))
* **partner-ui:** region create/edit pickers show all currencies ([5c1e237](https://github.com/Jaal-Yantra-Textiles/v2/commit/5c1e2372dd8002634bcfe487d8fec05db1c4a34e))
* **partner-api:** region list reuses admin's validator + query-config (no max-limit cap) ([f7605be](https://github.com/Jaal-Yantra-Textiles/v2/commit/f7605be97ea080f3e6889d4e6b044a0b1bebb496))
* **partner-api:** supported_currencies auto-expand uses updateStoresWorkflow + helpers.ts loads relation ([10608c6](https://github.com/Jaal-Yantra-Textiles/v2/commit/10608c688161ed374c1838d6a040eaba517118de))
* **partner-api:** tax-region list honors parent_id (and friends) from query ([c4a774a](https://github.com/Jaal-Yantra-Textiles/v2/commit/c4a774a88f8795362ca8e5e97be7464e3efa40de))
* **partner-api:** tax-region list reuses admin's validator + middleware ([8e6c1bf](https://github.com/Jaal-Yantra-Textiles/v2/commit/8e6c1bf0fe28df6373a3b39a0adef2807567e2b1))
* **partner-api:** tax-region list+create lowercase country/province codes ([2761b50](https://github.com/Jaal-Yantra-Textiles/v2/commit/2761b5019d2d2860fae56439a62cce6416e43793))
* **partner-api:** tax-region NULL filter uses \$eq operator form ([266217a](https://github.com/Jaal-Yantra-Textiles/v2/commit/266217ae93072c031ab8bf6dd3762cb8110b73c9))


### Features

* **partner-api:** auto-expand store.supported_currencies on region create/update ([7e94fd5](https://github.com/Jaal-Yantra-Textiles/v2/commit/7e94fd5f7192ed7351d38bc5317962bc7c551ca3))
* **scripts:** backfill partner_region links from store.default_region_id ([caafae7](https://github.com/Jaal-Yantra-Textiles/v2/commit/caafae718b2a01dfd71d2d64330cb814e5ee8254))
* **partner-api:** clone-on-write copies shipping-option region prices ([a6de176](https://github.com/Jaal-Yantra-Textiles/v2/commit/a6de176e21faa74710dc638442125be8ee01be83))
* **partner-api:** enrich region list with payment_providers + stamp partner provenance ([e6fb8ca](https://github.com/Jaal-Yantra-Textiles/v2/commit/e6fb8ca24ec554410339a46d0dd912460ae44077))
* **partner-api:** GET /partners/stores/:id/payment-providers ([7fe4383](https://github.com/Jaal-Yantra-Textiles/v2/commit/7fe43834dd572c104aaa13efb3f1e8dee4601b25))
* **partner-ui:** info banner above partner region list ([3fed9da](https://github.com/Jaal-Yantra-Textiles/v2/commit/3fed9dafde5d0f241542612723c50e59112d9a25)), closes [#259](https://github.com/Jaal-Yantra-Textiles/v2/issues/259) [#259](https://github.com/Jaal-Yantra-Textiles/v2/issues/259)
* **partner-api:** ref-counted region DELETE ([6808f4e](https://github.com/Jaal-Yantra-Textiles/v2/commit/6808f4ea61092bd22a6b225e9d61c2c2ee0a6fef)), closes [#257](https://github.com/Jaal-Yantra-Textiles/v2/issues/257)
* **partner-api:** region GET handlers use middleware-set queryConfig ([f16d702](https://github.com/Jaal-Yantra-Textiles/v2/commit/f16d7025e621b5f3ad3b7b69cfebff629d6338d5))
* **partner-api:** region update via workflow + clone-on-write on shared rows ([0ac4e08](https://github.com/Jaal-Yantra-Textiles/v2/commit/0ac4e08a7237bb081cf49b5ff943fd5b90fc7f91)), closes [#257](https://github.com/Jaal-Yantra-Textiles/v2/issues/257) [#257](https://github.com/Jaal-Yantra-Textiles/v2/issues/257)
* **partner-api:** region validators mirror admin shape ([b55e1ef](https://github.com/Jaal-Yantra-Textiles/v2/commit/b55e1efb3a4dcf724fea719abf8ccd80890927bc))
* **scripts:** seed canonical tax_regions for every admin region's countries ([052e443](https://github.com/Jaal-Yantra-Textiles/v2/commit/052e4438941b9b9261a9d3db531563f9284f2733)), closes [#259](https://github.com/Jaal-Yantra-Textiles/v2/issues/259)
* **partner-ui:** tax-region create exposes is_combinable + province_code ([4874f37](https://github.com/Jaal-Yantra-Textiles/v2/commit/4874f3732d84017dcaf555f29a8bfd9cb4f25a28))
* **partner-api:** wire region query middleware (parity scaffolding) ([5c440ee](https://github.com/Jaal-Yantra-Textiles/v2/commit/5c440eec753d98d26239d40fad85fdd72e43d38d))

## [13.10.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.10.1...v13.10.2) (2026-05-24)


### Bug Fixes

* **partner-api:** order/return/shipping-option field-shape crashes ([53531ea](https://github.com/Jaal-Yantra-Textiles/v2/commit/53531ea1291716cbaf930e8c4f585e5dfd767cad))
* **partner:** orders list relations + country column + plugins query ([a11fc52](https://github.com/Jaal-Yantra-Textiles/v2/commit/a11fc520e0403f3adc4c209e736569d8af4271ee))

## [13.10.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.10.0...v13.10.1) (2026-05-23)


### Bug Fixes

* **partner-api:** accept provider_id on tax-region create ([774c825](https://github.com/Jaal-Yantra-Textiles/v2/commit/774c8254823668d1aa429b8f086b3d9374c83789))
* **partner-api:** expand price_rules so region prices render in pricing grid ([e94d802](https://github.com/Jaal-Yantra-Textiles/v2/commit/e94d8028ee36a33c6b0f577284c3af64d663dc0b))
* **partner-api:** persist prices on shipping-option update ([bc1610b](https://github.com/Jaal-Yantra-Textiles/v2/commit/bc1610b51c70399973573aaf75df429deb7e0218))
* **partner-api:** persist stocked_quantity on level update ([51e99ae](https://github.com/Jaal-Yantra-Textiles/v2/commit/51e99ae3c6158569273c457eb5237bec600fe9d9))
* **partner-api:** route variant create/update through workflows ([2115875](https://github.com/Jaal-Yantra-Textiles/v2/commit/21158755d50a4d9e1ce2afa091f9b4b8cbfdde67))
* **partner-api:** seed inventory_level rows for new variants ([95ec961](https://github.com/Jaal-Yantra-Textiles/v2/commit/95ec961a1257e536dbef9dff63220e9e31a8e820))

# [13.10.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.9.0...v13.10.0) (2026-05-22)


### Features

* **storefront/chat:** onboarding as full-viewport focus modal + exit prompt ([d04199f](https://github.com/Jaal-Yantra-Textiles/v2/commit/d04199f23b81df3a46b7d6709c5369aa1a4ea450))

# [13.9.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.8.0...v13.9.0) (2026-05-22)


### Bug Fixes

* **storefront/chat-onboarding:** scroll the middle content on big screens ([bf34570](https://github.com/Jaal-Yantra-Textiles/v2/commit/bf345707a488c518afb97801acd66b571e895da3))


### Features

* **storefront/hero:** album-backed painting + centred chat search bar ([cdde428](https://github.com/Jaal-Yantra-Textiles/v2/commit/cdde4282762228bb6791843362dbefc9c1fee84f))

# [13.8.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.7.0...v13.8.0) (2026-05-22)


### Bug Fixes

* **productCatalog:** cap embed batch at 10 to satisfy DashScope limit ([686cc35](https://github.com/Jaal-Yantra-Textiles/v2/commit/686cc351771e1bb79fa31de4bd1b4b9425475041))
* **store/ai/search:** drop calculated_price fields pending pricing context ([8be2417](https://github.com/Jaal-Yantra-Textiles/v2/commit/8be241742ee5e0cd53a30fcf4e90fe528ac0bef7))
* **storefront/chat-modal:** scroll behaviour + friendlier reply copy ([ef8a292](https://github.com/Jaal-Yantra-Textiles/v2/commit/ef8a292db4964bab59d89e185f4b7ff8874093c9))


### Features

* **storefront:** chat-modal search at home + inline product search on /store ([6ffd5ed](https://github.com/Jaal-Yantra-Textiles/v2/commit/6ffd5edf21640877165ce32794996ce3d6b393ed))
* **storefront/chat-agent:** streaming concierge with onboarding + brand corpus ([c636a66](https://github.com/Jaal-Yantra-Textiles/v2/commit/c636a66e0d3c8444ebe8d6c32c608a24353d71ef))

# [13.7.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.6.0...v13.7.0) (2026-05-21)


### Bug Fixes

* **ai-search:** hard timeout + PgVector id + inline encrypt + AI filter ([00434e7](https://github.com/Jaal-Yantra-Textiles/v2/commit/00434e7ab38f74800e9fb3c7498b768593dbfbe7))
* **storefront/search:** route AI search through a server action ([36adfb8](https://github.com/Jaal-Yantra-Textiles/v2/commit/36adfb8f23c4d0dfea6dde64fc4aa5c33ba3f990))


### Features

* **ai:** Create-AI-provider admin UI + env-vars backfill script ([469adc1](https://github.com/Jaal-Yantra-Textiles/v2/commit/469adc1c1ce3728477b2a648a3f5897a3dac3b12)), closes [#242](https://github.com/Jaal-Yantra-Textiles/v2/issues/242)
* **store/ai/search:** free OpenRouter → DashScope → CF Workers AI chain ([bf0ebb9](https://github.com/Jaal-Yantra-Textiles/v2/commit/bf0ebb9d5d7a68060663fb60826714660811300b))
* **ai:** lookup AI provider config from external-platforms (env fallback) ([bf67d95](https://github.com/Jaal-Yantra-Textiles/v2/commit/bf67d954262870c75d0b451e8d154a3bf5396dc7))
* **ai:** migrate FAL_KEY to External Platforms (new role ai_image_gen) ([203b081](https://github.com/Jaal-Yantra-Textiles/v2/commit/203b081e3e0cf64ab08c3c48f118af2682225939))
* **storefront/home:** one-shot hero + responsive coming-soon search ([7bc5bba](https://github.com/Jaal-Yantra-Textiles/v2/commit/7bc5bbaf03bf353fddafee8853363326a35ba7e5))
* **store/ai/search:** partner-storefront attribution + CF embeddings ([c06ddaf](https://github.com/Jaal-Yantra-Textiles/v2/commit/c06ddaff67ca6cae0963fad25f67a07111625a7e))
* **store/ai:** semantic product search backed by PgVector ([1348450](https://github.com/Jaal-Yantra-Textiles/v2/commit/1348450def2c8ca94a74b90db3cb77fd90b84866))
* **storefront/home:** wire natural-language product search ([a1a30e9](https://github.com/Jaal-Yantra-Textiles/v2/commit/a1a30e904bd0c3ace8bcead1e455350b7db95ac9))

# [13.6.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.5.0...v13.6.0) (2026-05-20)


### Bug Fixes

* **admin/inventory:** accept fields query param on raw-materials list ([1538b24](https://github.com/Jaal-Yantra-Textiles/v2/commit/1538b24bce0d82ba4a832d3970f15ddeb455a5eb))
* **lockfile:** add deploy/cloudflare importer entry ([3c3a9b9](https://github.com/Jaal-Yantra-Textiles/v2/commit/3c3a9b965cee9482f36a5dfbfd6349d9fb172163))
* **desk:** always mount Layout, overlay EmptyDesk on top when empty ([832d4e9](https://github.com/Jaal-Yantra-Textiles/v2/commit/832d4e92c155cefaf258a77f2c39892376609e9f))
* **desk:** bump localStorage key to v2 to drop broken-period blobs ([62b75e9](https://github.com/Jaal-Yantra-Textiles/v2/commit/62b75e925778bc6ea6107d95a7dd0ff5923d1de6))
* **desk:** derive empty state from model, not the active-tab-store ([361deb0](https://github.com/Jaal-Yantra-Textiles/v2/commit/361deb09e8f45c62b72bef8d300459351c6c2c21))
* **deploy:** lock manifest to deployed prod state (rev:6) ([7af3604](https://github.com/Jaal-Yantra-Textiles/v2/commit/7af3604c58c1cf7712b85f48c7e21944fa2e4f81))
* **ci:** lowercase GHCR image + pin sha as primary tag ([c93b1d5](https://github.com/Jaal-Yantra-Textiles/v2/commit/c93b1d56a5bd7eb914ded6f30ab9dbdc591e1a29))
* **partner-ui:** migrate to zod v4 (broken by backend 2.15.2 bump) ([1df678b](https://github.com/Jaal-Yantra-Textiles/v2/commit/1df678be1d2844b9afd66af68b2f37a49f147a67))
* **docs:** pin react-router inside v5 react-router-dom subtree ([2470dd9](https://github.com/Jaal-Yantra-Textiles/v2/commit/2470dd9386d7f7111f37d2c4404798b550603674))
* **ci:** unblock copilot svc deploy in CI ([55a1933](https://github.com/Jaal-Yantra-Textiles/v2/commit/55a1933db2312f9948fcd24e5472f7624a92328c)), closes [#237](https://github.com/Jaal-Yantra-Textiles/v2/issues/237)
* **ci:** use --force on copilot svc deploy so ECS actually rolls tasks ([6cde967](https://github.com/Jaal-Yantra-Textiles/v2/commit/6cde96762dd2ca32218f501446e06ce9baed6afc)), closes [#239](https://github.com/Jaal-Yantra-Textiles/v2/issues/239)


### Features

* **desk:** Alt+W keyboard shortcut to close active tab ([693297d](https://github.com/Jaal-Yantra-Textiles/v2/commit/693297df9d3fc86c79f79bce02df308278ef7466))
* **ci:** auto-deploy to AWS ECS on push to main ([bf3b7c8](https://github.com/Jaal-Yantra-Textiles/v2/commit/bf3b7c852ced11e3e82716770fa20a14a19dc697))
* **deploy:** AWS ECS Fargate infrastructure (Phase 0) ([8cf04d9](https://github.com/Jaal-Yantra-Textiles/v2/commit/8cf04d97c1a0af796f991e5e5ba356601179cf9b)), closes [#1](https://github.com/Jaal-Yantra-Textiles/v2/issues/1)
* **desk:** cross-tab open helper (openTabAt) ([a9d7c27](https://github.com/Jaal-Yantra-Textiles/v2/commit/a9d7c27189aa251ec9999e047e653b668930a4ef))
* **desk:** persist workspace UI to db via user.metadata ([b06c76c](https://github.com/Jaal-Yantra-Textiles/v2/commit/b06c76c02439ce8eadbccb375566fbeaea03c72c))
* **desk:** versioned persistence + save-failed toast + reset action ([d0e861f](https://github.com/Jaal-Yantra-Textiles/v2/commit/d0e861f566da46e5d14b29a81cdf3006243e30c2))
* **deploy:** wire ECS deploy events + email alerts to SNS ([6ff3e65](https://github.com/Jaal-Yantra-Textiles/v2/commit/6ff3e6522cf6f68273d190f692dcd923cad36090))

# [13.5.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.4.0...v13.5.0) (2026-05-14)


### Bug Fixes

* **theme-editor:** close live-preview gaps for footer + home-section panels ([3347028](https://github.com/Jaal-Yantra-Textiles/v2/commit/33470289156a493f593937595edafeea2b59a13d))
* **partners:** default variant title falls back to product title ([24bd47d](https://github.com/Jaal-Yantra-Textiles/v2/commit/24bd47dcf818256219bbc4f742b5e78ef9b14c01))
* **website:** make page-by-domain lookup honor aliases + partner fallback ([8926513](https://github.com/Jaal-Yantra-Textiles/v2/commit/892651393c1475e429e39a8972a6a601508216ba))
* **store:** override /store/products to bypass index engine for category/tag ([12ea843](https://github.com/Jaal-Yantra-Textiles/v2/commit/12ea8438c55dadb36701937a551f10bc9651af75))
* **partner-ui:** redirect to /product-types after creating a type ([4866de5](https://github.com/Jaal-Yantra-Textiles/v2/commit/4866de558188c55dc5936d79711e335b4bbbe119))
* **store:** satisfy TS in /store/products getProducts override ([fb3a95d](https://github.com/Jaal-Yantra-Textiles/v2/commit/fb3a95d6cd75986c44ac5cf4ca3976dcfbccae70))
* **partners:** scope product-collection handle per store ([95be014](https://github.com/Jaal-Yantra-Textiles/v2/commit/95be0144e4e9b3dbc1882f61d784948285546db3))


### Features

* **theme-editor:** add editor panels for the 5 home sub-sections + a real sections-order UI ([02ce894](https://github.com/Jaal-Yantra-Textiles/v2/commit/02ce894643810a4b1d98ad859fb2f8e9ebb11a64))
* **theme-editor:** lift InlinePreview overlay for product_page and cart ([6a98619](https://github.com/Jaal-Yantra-Textiles/v2/commit/6a9861940d63a6a56cb7e0e5f202b086e01c45b4))

# [13.4.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.3.0...v13.4.0) (2026-05-13)


### Bug Fixes

* **partner-subscription:** correct PayU hash + gate plan activation on verification ([d970f98](https://github.com/Jaal-Yantra-Textiles/v2/commit/d970f98b81cc5c08fb012aec3b8dc7a8bcc70c76))
* **partner-storefront:** read columns first, strip legacy metadata on write ([f3628cb](https://github.com/Jaal-Yantra-Textiles/v2/commit/f3628cbb2576a9b9e0f79ac2712e2ca00c68a009))


### Features

* **partner-storefront:** apply Vercel's recommended DNS via Cloudflare ([7ebb4a5](https://github.com/Jaal-Yantra-Textiles/v2/commit/7ebb4a5edff6f80e8a8b64c70d6d031381acfb92))

# [13.3.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.2.0...v13.3.0) (2026-05-12)


### Bug Fixes

* **admin:** hide ad-planning sub-routes from sidebar + add missing Goals card ([40ab83d](https://github.com/Jaal-Yantra-Textiles/v2/commit/40ab83d59fb9c06914ec095f7830586377c38a76))


### Features

* **admin:** /admin/operations hub gathers reporting + tools behind one entry ([dfac85d](https://github.com/Jaal-Yantra-Textiles/v2/commit/dfac85db2bc7f4651d04f9a6023ce4ad04f0359b))
* **admin:** 3 more hubs — Production, Audience, Content — + equal-height cards ([a43de4d](https://github.com/Jaal-Yantra-Textiles/v2/commit/a43de4dbfa6f42618e216cee4ee3b9a9f245637e))
* **search-console:** per-website Google Search Console view + sync ([3b50af7](https://github.com/Jaal-Yantra-Textiles/v2/commit/3b50af7d982227d2bbed6aea60febe30c53fd3a7)), closes [#218](https://github.com/Jaal-Yantra-Textiles/v2/issues/218)

# [13.2.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.1.1...v13.2.0) (2026-05-12)


### Bug Fixes

* **google-ads:** surface Test-access dev token + specific error codes on sync 403 ([3996532](https://github.com/Jaal-Yantra-Textiles/v2/commit/399653294478e613d77e4d0ec1e5fda347fdb472))


### Features

* **ads:** generalize Meta Ads surface to /admin/ads/* + enrich Google sync ([1bf07a6](https://github.com/Jaal-Yantra-Textiles/v2/commit/1bf07a6f2a17a8a643a9a395528afe2f83292e10))
* **admin:** unified /admin/ads UI for Meta + Google ([5acb99f](https://github.com/Jaal-Yantra-Textiles/v2/commit/5acb99fb1c9e55841bf4799292cc66fc326a753e)), closes [#215](https://github.com/Jaal-Yantra-Textiles/v2/issues/215)

## [13.1.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.1.0...v13.1.1) (2026-05-12)


### Bug Fixes

* **google-ads:** send login-customer-id so child CIDs under an MCC stop 403'ing ([685bbd5](https://github.com/Jaal-Yantra-Textiles/v2/commit/685bbd59010c65f4a1df030772513ea21e86ec7c))

# [13.1.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v13.0.0...v13.1.0) (2026-05-11)


### Bug Fixes

* **cors:** also allow registered website + alias domains from DB ([703e92d](https://github.com/Jaal-Yantra-Textiles/v2/commit/703e92dc93594e521f09f4943a0a7201e465e557)), closes [#211](https://github.com/Jaal-Yantra-Textiles/v2/issues/211)
* **cors:** auto-allow *.ROOT_DOMAIN in /web + /partners middlewares ([3426f53](https://github.com/Jaal-Yantra-Textiles/v2/commit/3426f5357f3461cb9b3932fe5fcdfc81fae8883f))


### Features

* **marketing:** hubs from stock_location + lead_time from production_runs ([6fb77af](https://github.com/Jaal-Yantra-Textiles/v2/commit/6fb77af6388141b37fcd3901e5c118c1d561fa03))
* **marketing-seed:** seed 'contact' form handle for jyt-web /contact page ([991542e](https://github.com/Jaal-Yantra-Textiles/v2/commit/991542e1610ab56d640a3d255ce279c6ddfad03c))

# [13.0.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.15.0...v13.0.0) (2026-05-11)


### Bug Fixes

* [DX-1030] State/province should not be required during checkout ([f337acd](https://github.com/Jaal-Yantra-Textiles/v2/commit/f337acd3b717c6b23b64d5af5c72af1128c08920))
* [dx-1035] Changing password breaks the application ([97a9490](https://github.com/Jaal-Yantra-Textiles/v2/commit/97a94901a7a23c43feb984583a5012f4c624b473))
* [DX-1036] Updating billing address always fails ([710a3b9](https://github.com/Jaal-Yantra-Textiles/v2/commit/710a3b9a501d9f4b5b9efbb7665098cb77051b30))
* [dx-1037] Prices of taxes are not included in Shipping prices ([b74bcd1](https://github.com/Jaal-Yantra-Textiles/v2/commit/b74bcd12cf97535acb0b63f837e110206db887c2))
* [dx-1038] add isValidVariant check ([5764b44](https://github.com/Jaal-Yantra-Textiles/v2/commit/5764b4463833f8538a3d632979a6702e33b8f31f))
* 404 state ([10df152](https://github.com/Jaal-Yantra-Textiles/v2/commit/10df1524610411737fea0c18ae9d3948bb75c7ad))
* add cookie security ([5bd6da7](https://github.com/Jaal-Yantra-Textiles/v2/commit/5bd6da741630b4de2f357e09b8baeb764251da10))
* **checkout:** add missing onChange to billing city input ([4cd6db2](https://github.com/Jaal-Yantra-Textiles/v2/commit/4cd6db2c65af84ff425766be3255f6aa14acb062))
* **checkout:** add missing onChange to billing city input ([b0b3bcf](https://github.com/Jaal-Yantra-Textiles/v2/commit/b0b3bcfceb09c807f1353cc6945ede02849cc4a7))
* **partner-ui:** add null-safe variant id check and include inventory_items in variants API ([caf4a3b](https://github.com/Jaal-Yantra-Textiles/v2/commit/caf4a3b98afa17f6d2521b6fa3911f792a5f728f))
* additional link fixes ([3ed83e2](https://github.com/Jaal-Yantra-Textiles/v2/commit/3ed83e294b47b28c26d50b9dc979008fed688bd9))
* address updates ([1a90e77](https://github.com/Jaal-Yantra-Textiles/v2/commit/1a90e77ad2474a581a5ef25a8533e9207bdaf448))
* adjust design to match the other sections ([7f742c4](https://github.com/Jaal-Yantra-Textiles/v2/commit/7f742c4853a20fc62bebd92a7890b2f1a682016f))
* adjust login-template padding ([de719dd](https://github.com/Jaal-Yantra-Textiles/v2/commit/de719dd3e6f31bf21075171097cad10e72097d6f))
* adjust the padding on the mobile account page ([7008584](https://github.com/Jaal-Yantra-Textiles/v2/commit/70085849c9c76b2108880811d383604bb0960bf9))
* **admin:** allow limit/offset/q/status on /admin/partners list ([87053d7](https://github.com/Jaal-Yantra-Textiles/v2/commit/87053d75ec27234f16bca53ca49f3d9bfcf6250c))
* axiosAdapter key typo ([be00546](https://github.com/Jaal-Yantra-Textiles/v2/commit/be00546cfbf4daf59ee4d51e2e7edc0c4121b69f))
* **websites:** backfill default pages and surface domain aliases in admin ([3da44a1](https://github.com/Jaal-Yantra-Textiles/v2/commit/3da44a1d4f1cb0a54d8fa91b030671a4594cf83f))
* base url +  env template ([764cf5a](https://github.com/Jaal-Yantra-Textiles/v2/commit/764cf5a9d7e6df7dfcd00548f3d1652b320d5a40))
* **whatsapp:** base64-encode inbound media before workflow upload ([a962b4c](https://github.com/Jaal-Yantra-Textiles/v2/commit/a962b4cea2c8899b58606fa47287452626bcf658))
* better typing of app ([#69](https://github.com/Jaal-Yantra-Textiles/v2/issues/69)) ([018acb9](https://github.com/Jaal-Yantra-Textiles/v2/commit/018acb925465c68f88d70104803af30cb63c131f))
* bring back regions dependency ([17ccb3e](https://github.com/Jaal-Yantra-Textiles/v2/commit/17ccb3e79bebd1be6b7de6502bcc44fe00f1c067))
* build ([e86c676](https://github.com/Jaal-Yantra-Textiles/v2/commit/e86c6760237d3950f961cee25e009db5c94dd2e1))
* build ([683dc8e](https://github.com/Jaal-Yantra-Textiles/v2/commit/683dc8e83aed5e1ec907533df3befea81fd36694))
* build ([1d9701a](https://github.com/Jaal-Yantra-Textiles/v2/commit/1d9701a90d5d0201d7d47b60ebefea86dd0cab48))
* build ([74a019e](https://github.com/Jaal-Yantra-Textiles/v2/commit/74a019e456be478fdd1a7a2be63d8f37c850b52f))
* build ts errors ([cdf7242](https://github.com/Jaal-Yantra-Textiles/v2/commit/cdf7242be5dc2f4ad3e4d444ea4448e7000f12a2))
* button spacing ([c2d9fe0](https://github.com/Jaal-Yantra-Textiles/v2/commit/c2d9fe0938b673e51cad512f1ffe3855b49934d3))
* cache optimizations ([bec2951](https://github.com/Jaal-Yantra-Textiles/v2/commit/bec29514a5f9fede544bb5312df2ba8ace1f71ea))
* calculate price issue ([7af23f1](https://github.com/Jaal-Yantra-Textiles/v2/commit/7af23f144127216c7edd221fa1fdf0ed8b40098c))
* cart crash on backorders ([#105](https://github.com/Jaal-Yantra-Textiles/v2/issues/105)) ([8671332](https://github.com/Jaal-Yantra-Textiles/v2/commit/86713324c7af654adcb5b08d4942cd365d0bf06c))
* cart dropdown ([2aa6e8b](https://github.com/Jaal-Yantra-Textiles/v2/commit/2aa6e8bc423eb3e0c120f385659390e44eabddb2))
* cart totals issues and promos not stacking ([#511](https://github.com/Jaal-Yantra-Textiles/v2/issues/511)) ([fb0ef6b](https://github.com/Jaal-Yantra-Textiles/v2/commit/fb0ef6b4cc1ac2c5facd872ac36ee5457a94e532))
* cart totals issues and promos not stacking ([#511](https://github.com/Jaal-Yantra-Textiles/v2/issues/511)) ([eac359c](https://github.com/Jaal-Yantra-Textiles/v2/commit/eac359cc8d52f1d33d8712e18e4e0f38940afb3e))
* Cart translation sync ([67e50aa](https://github.com/Jaal-Yantra-Textiles/v2/commit/67e50aaeffa0ceef5e6c23ab65318d47fbb02bd6))
* center the search page position ([8caae34](https://github.com/Jaal-Yantra-Textiles/v2/commit/8caae34867026cda0ad2d48c428c82c9d7dfd90c))
* **mobile:** centre Plus button, remove Tools toggle, auto-pan on empty canvas ([cea0b8d](https://github.com/Jaal-Yantra-Textiles/v2/commit/cea0b8dc050941d09f540c8e71955a55fbd4766d))
* change flag ([1c5f744](https://github.com/Jaal-Yantra-Textiles/v2/commit/1c5f744e991389504e52ae39cfe84b74902353d7))
* change origin_country to material in product info ([#93](https://github.com/Jaal-Yantra-Textiles/v2/issues/93)) ([7a5e0c8](https://github.com/Jaal-Yantra-Textiles/v2/commit/7a5e0c81c2d4346ae01519157b380b72f5227c05))
* changed dev port to 8000, so it is inline with other starters ([#8](https://github.com/Jaal-Yantra-Textiles/v2/issues/8)) ([a410ac2](https://github.com/Jaal-Yantra-Textiles/v2/commit/a410ac262dc3789b71ad411b0276f27c237b76f5))
* Changes to make order details load ([fbd03db](https://github.com/Jaal-Yantra-Textiles/v2/commit/fbd03db9212e9979ffa9e2c09aebbfae4ef7c21e))
* check stocked quantity if variant has managed inventory ([5b287c6](https://github.com/Jaal-Yantra-Textiles/v2/commit/5b287c6132e910d2e1762df931c4ef6c38c005be))
* checkout shipping address behaviour ([5eb42f2](https://github.com/Jaal-Yantra-Textiles/v2/commit/5eb42f2b4f09292f8a58b1935fa6684da94c769b))
* checkout state ([a9bff08](https://github.com/Jaal-Yantra-Textiles/v2/commit/a9bff08229d2a48d525fe9ce666b8b71802a2872))
* checkout state ([3c47b11](https://github.com/Jaal-Yantra-Textiles/v2/commit/3c47b112cd2750ff306bcf7d406e4b218b2b6e4b))
* checkout state fix ([b41fce9](https://github.com/Jaal-Yantra-Textiles/v2/commit/b41fce954c69d8daf6b4f2b545ebcc98cff85cca))
* **zod:** clean up remaining v4 build errors (z.record, error.errors, addIssue, default) ([11fb33b](https://github.com/Jaal-Yantra-Textiles/v2/commit/11fb33b6858185254ddbc8074998875e4494f55f))
* cleanup ([169e7f8](https://github.com/Jaal-Yantra-Textiles/v2/commit/169e7f84dc2efab1e6270dda5afc013c7074d2ed))
* cleanup ([26c57df](https://github.com/Jaal-Yantra-Textiles/v2/commit/26c57df01c776c21f2c49d7e4cbd2e5c9616235a))
* cleanup ([4bb007b](https://github.com/Jaal-Yantra-Textiles/v2/commit/4bb007b5da28bda023e1d75f9a72294831fe72ba))
* cleanup ([7db9eab](https://github.com/Jaal-Yantra-Textiles/v2/commit/7db9eab86ff6e0375beca1adb549dc5725964206))
* cleanup ([ce42a82](https://github.com/Jaal-Yantra-Textiles/v2/commit/ce42a82aa8bfd53f5d96cd3efe6497248b3a6d68))
* cleanup ([31b2f6e](https://github.com/Jaal-Yantra-Textiles/v2/commit/31b2f6e9f924475c9f1abd4ccb5517ed15731066))
* cleanup ([737fdc0](https://github.com/Jaal-Yantra-Textiles/v2/commit/737fdc0b74e197a339e22ef743998ca2ab529541))
* Cleanup and correct payment processor handling ([0f5244f](https://github.com/Jaal-Yantra-Textiles/v2/commit/0f5244f0f9b8f846e6b2ecf9f761bd81d1f348f5))
* cleanup imports ([4725fde](https://github.com/Jaal-Yantra-Textiles/v2/commit/4725fde24f30c3b8212744d34d36aee7b101b01f))
* Cleanup unused functions and only use convert to locale for money formatting ([cf8faff](https://github.com/Jaal-Yantra-Textiles/v2/commit/cf8faffad0f5b16bcd13a09b4933c62aabed7e3c))
* cleanup, note ([f385cf4](https://github.com/Jaal-Yantra-Textiles/v2/commit/f385cf4a2ad869299d426da2fe9cd54760ad1dd4))
* cleanups ([06b3a0e](https://github.com/Jaal-Yantra-Textiles/v2/commit/06b3a0e7c8b621b11edd95a41afe6c1e36a20398))
* collection infinite scroll ([4616ed4](https://github.com/Jaal-Yantra-Textiles/v2/commit/4616ed48a0f972a4f2490a27c69fc63aa5de61b4))
* comment typos ([f0d245f](https://github.com/Jaal-Yantra-Textiles/v2/commit/f0d245fe669b5e7aaa8960d7eac6df869cffda36))
* conditional rendering ([67e8ae7](https://github.com/Jaal-Yantra-Textiles/v2/commit/67e8ae74a19bbd0c7716a6b5c580e0618c524ea8))
* **partner-ui:** consume WhatsApp deep-link wa_token to auto-auth ([5b5a788](https://github.com/Jaal-Yantra-Textiles/v2/commit/5b5a788c3a4c4f16b102638c913c3dcdaabdb889))
* content-container padding ([a25d80b](https://github.com/Jaal-Yantra-Textiles/v2/commit/a25d80b4e55bd13cba90b139a5cf224470614eaa))
* controlled state in checkout form ([f0d3741](https://github.com/Jaal-Yantra-Textiles/v2/commit/f0d37410f21e8e61c4a03e8e096bc3732660093e))
* copy ([f13af0b](https://github.com/Jaal-Yantra-Textiles/v2/commit/f13af0b339df0a4c22833a375006b32bec759c46))
* correct line item calculations when admentments exist ([471fcff](https://github.com/Jaal-Yantra-Textiles/v2/commit/471fcff5ff155cd460c2cd332c555d9af9f3c4c4))
* country list order ([fb851ed](https://github.com/Jaal-Yantra-Textiles/v2/commit/fb851ed581312a8bce36b42c470a0ee6a25e90d6))
* country loader controlled ([#99](https://github.com/Jaal-Yantra-Textiles/v2/issues/99)) ([b205f49](https://github.com/Jaal-Yantra-Textiles/v2/commit/b205f49670c1771960227f57df4f2eccf55cbd24))
* create client fails due to empty body ([#24](https://github.com/Jaal-Yantra-Textiles/v2/issues/24)) ([ddc907c](https://github.com/Jaal-Yantra-Textiles/v2/commit/ddc907c060807f1e0879ae0019c68e3fcaeea109))
* customer registration unauthorized error ([f0e1f28](https://github.com/Jaal-Yantra-Textiles/v2/commit/f0e1f28163845e2b64e55979a36649e46055c360))
* debug ([a2c9262](https://github.com/Jaal-Yantra-Textiles/v2/commit/a2c926269b924450ba473bfc5c094caf76ca008f))
* default region fallback us ([4be92db](https://github.com/Jaal-Yantra-Textiles/v2/commit/4be92db9280d27857d3680cbb31afc873289f110))
* discount code ([59a2508](https://github.com/Jaal-Yantra-Textiles/v2/commit/59a2508ec684eadff4ca44b25d895426a990e32f))
* Dont throw if customer not available ([5b38dd6](https://github.com/Jaal-Yantra-Textiles/v2/commit/5b38dd6213c5c0dae1a9ba932c6b678920d2b463))
* **storefront:** drop node-linker=hoisted so pnpm symlinks react instead of duplicating it ([caea4ec](https://github.com/Jaal-Yantra-Textiles/v2/commit/caea4ecad2a1e11d30a523a425570de9e935ed2d))
* e2e build ([27685a9](https://github.com/Jaal-Yantra-Textiles/v2/commit/27685a988d21b3911bf548bbdff8a519c3797ce1))
* e2e cli version ([ee4c684](https://github.com/Jaal-Yantra-Textiles/v2/commit/ee4c6845824a942f7902a99f9021db9dedff2d8d))
* e2e node version ([3f5dc23](https://github.com/Jaal-Yantra-Textiles/v2/commit/3f5dc23f75e52270bdf450a832ff4b5edef5aa2b))
* empty array handling ([dfdacb4](https://github.com/Jaal-Yantra-Textiles/v2/commit/dfdacb4033156db682b9495edc895ebcf90fac32))
* empty search page ([d03d3f7](https://github.com/Jaal-Yantra-Textiles/v2/commit/d03d3f726d3bb509e374c7a4637ceba5c9a74ae8))
* enforce light mode ([abd5b2b](https://github.com/Jaal-Yantra-Textiles/v2/commit/abd5b2ba5dcfc78d004f03343d62607c9f11d396))
* **visual_flows:** enforce strict filter resolution in read-data to prevent silent misqueries ([1665fb7](https://github.com/Jaal-Yantra-Textiles/v2/commit/1665fb7ab39de6b09582096aec4c5fc1209be672))
* escape apos ([04aa4c3](https://github.com/Jaal-Yantra-Textiles/v2/commit/04aa4c3a439c0085f200a2eac29f7b213511522f))
* exclude crawlers from middleware ([8afa1a2](https://github.com/Jaal-Yantra-Textiles/v2/commit/8afa1a2aa70f6e1f8328876f153f170c6ceef92b))
* **visual-flows:** execute_code validator strips strings before comments ([7dfbad7](https://github.com/Jaal-Yantra-Textiles/v2/commit/7dfbad72870642550a8537f91420fc2144e06707))
* fallback when stripe key is empty ([6ca64fa](https://github.com/Jaal-Yantra-Textiles/v2/commit/6ca64fa1d9977e53d86dda3c7810b752fa7efc53))
* **design-editor:** fix image load race condition, add material/partner canvas badges, improve mobile layout ([cd6ff99](https://github.com/Jaal-Yantra-Textiles/v2/commit/cd6ff99df097f2a9c6c87a6c964ea1317dcb1e3c))
* fix incorrect variable name in .env.template ([3c01a67](https://github.com/Jaal-Yantra-Textiles/v2/commit/3c01a67503ed22721b3c41f993cf845ca25fc7e6))
* Fix the checkout flow and orders page ([89cd1d1](https://github.com/Jaal-Yantra-Textiles/v2/commit/89cd1d13eb92017156eb10b8ad42d8da428cdcd1))
* **partner-ui:** fix variant media filtering and route modal context usage ([2df2b57](https://github.com/Jaal-Yantra-Textiles/v2/commit/2df2b577234da4b3b146f0be979982c5251a9a89))
* fixes for projects where translation isn't enabled ([#555](https://github.com/Jaal-Yantra-Textiles/v2/issues/555)) ([405cd03](https://github.com/Jaal-Yantra-Textiles/v2/commit/405cd03f9586d8b1ce87ac096bdaafc3e350d35c))
* footer mobile spacing ([d75c2b5](https://github.com/Jaal-Yantra-Textiles/v2/commit/d75c2b510a6904a37b3bd93ef6cec34fc5e0196a))
* **jest:** force CJS output on swc transforms (tokenx still ESM after [#166](https://github.com/Jaal-Yantra-Textiles/v2/issues/166)) ([37e7639](https://github.com/Jaal-Yantra-Textiles/v2/commit/37e763935a8e450d4c658b7aaab0b77ea559e743))
* force light mode ([5c8ccea](https://github.com/Jaal-Yantra-Textiles/v2/commit/5c8ccea08661266ff74eb156e7324f255b482d2e))
* formatting + fix `legacyBehaviour` ([2607271](https://github.com/Jaal-Yantra-Textiles/v2/commit/2607271fd64ccb9ccf54781cdc8e4a0a7f3f5775))
* getVariantPrices now returns the correct prices ([#10](https://github.com/Jaal-Yantra-Textiles/v2/issues/10)) ([190b18d](https://github.com/Jaal-Yantra-Textiles/v2/commit/190b18db021c2a68b443e3bfebbfc28871aa818a))
* handle > 6 items in footer nav ([ec86789](https://github.com/Jaal-Yantra-Textiles/v2/commit/ec86789636777bc86dd8ce225f632a3e9a93f4bf))
* handle 404 ([faacafb](https://github.com/Jaal-Yantra-Textiles/v2/commit/faacafb71dd89b294cc9971c27d7931c10be551d))
* handle checkout loading indicators ([cfad17c](https://github.com/Jaal-Yantra-Textiles/v2/commit/cfad17c494f9794734927a2b0b66f5998a6d7edc))
* **checkout:** handle error on invalid promo code ([0027ca4](https://github.com/Jaal-Yantra-Textiles/v2/commit/0027ca408d685287b9f7b37455fb34a1213f07e6))
* **checkout:** handle error on invalid promo code ([3604c0f](https://github.com/Jaal-Yantra-Textiles/v2/commit/3604c0fea68b1331e7302a1a8a3ace055e639077))
* **jest:** handle ESM-only tokenx transitive (@mastra/core dep) ([a9626c7](https://github.com/Jaal-Yantra-Textiles/v2/commit/a9626c79eca843d90dc8d4888ed297ae9de3b19d))
* **visual_flows:** handle WhatsApp template variables as string or array ([7500fd9](https://github.com/Jaal-Yantra-Textiles/v2/commit/7500fd9dc1538e5f0ea037fbbf3d98055e407fcb))
* handle when no region with country configured ([#520](https://github.com/Jaal-Yantra-Textiles/v2/issues/520)) ([886487d](https://github.com/Jaal-Yantra-Textiles/v2/commit/886487df4ca31d84b4c2f5e41f50a37628f9d438))
* handle when no region with country configured ([#520](https://github.com/Jaal-Yantra-Textiles/v2/issues/520)) ([1277359](https://github.com/Jaal-Yantra-Textiles/v2/commit/12773596afd821c13da8c6f57ecc31d3035878e3))
* homepage performance ([ec912fc](https://github.com/Jaal-Yantra-Textiles/v2/commit/ec912fc666d660e424f930c12f2e94254cb6fc4c))
* image gallery ([c4c9b19](https://github.com/Jaal-Yantra-Textiles/v2/commit/c4c9b1980aff49ac7908b22c0c3ffc1f692afda4))
* images + prices ([6550b7d](https://github.com/Jaal-Yantra-Textiles/v2/commit/6550b7de04a36a716e25daeb2a473325bb3c846c))
* Incldue customer auth. in create cart request ([cf9aab2](https://github.com/Jaal-Yantra-Textiles/v2/commit/cf9aab2315fcc5f83f9758f782bc852cddcfa3d4))
* indendations ([10473b7](https://github.com/Jaal-Yantra-Textiles/v2/commit/10473b73ec1884c8638b33ea6a7d3c23514c8b13))
* infinite loop in collection pages ([ece5fe5](https://github.com/Jaal-Yantra-Textiles/v2/commit/ece5fe5010e8e87a80ecc16fd6e4ca9b7bc3f2d4))
* initPayment ([2d5e187](https://github.com/Jaal-Yantra-Textiles/v2/commit/2d5e187fdf1ff45e5ad4e9414f463d466add7b69))
* inventory quantity check change ([c7c1167](https://github.com/Jaal-Yantra-Textiles/v2/commit/c7c1167524af634dab3453b53a4cca0f38655a4a))
* Issues with Product types ([292d0f0](https://github.com/Jaal-Yantra-Textiles/v2/commit/292d0f09d19a4c7dad21ae02f6288cbf9605c027))
* layouts ([dbed9b9](https://github.com/Jaal-Yantra-Textiles/v2/commit/dbed9b935cde159e5b20740f90268a518bcd0cf4))
* legacyBehavior on `Link` ([2b1863c](https://github.com/Jaal-Yantra-Textiles/v2/commit/2b1863c7b27d8e2f2947df8f721ae994424bc50b))
* lint ([#417](https://github.com/Jaal-Yantra-Textiles/v2/issues/417)) ([8127216](https://github.com/Jaal-Yantra-Textiles/v2/commit/8127216ac2acb29dbf684727ff0a3158e840a87b))
* logout ([8179f75](https://github.com/Jaal-Yantra-Textiles/v2/commit/8179f757a31ca9936e869de9f3b651fc1baf9515))
* logs cleanup ([8175704](https://github.com/Jaal-Yantra-Textiles/v2/commit/81757042991fd272fe7d7b389e61fffc70224b24))
* **mobile:** make Plus icon larger and bolder to fill the circle button ([b043e01](https://github.com/Jaal-Yantra-Textiles/v2/commit/b043e01fd03d95b29e44a6af8c68dc81b47ebba8))
* medusaRequest types ([456b439](https://github.com/Jaal-Yantra-Textiles/v2/commit/456b439f12eb55af37e9c1a39a1061a455565ce6))
* medusav2 feature flag ([d05831b](https://github.com/Jaal-Yantra-Textiles/v2/commit/d05831b60ca729a7e1b31ddca59ccc93e7571780))
* meta desc ([dd047a5](https://github.com/Jaal-Yantra-Textiles/v2/commit/dd047a575196017116c62cc531a52212b538da34))
* middlewacre logic ([e860ddd](https://github.com/Jaal-Yantra-Textiles/v2/commit/e860ddd9965551b8596a039e59f13af971520ce2))
* middleware ([2f8b0ff](https://github.com/Jaal-Yantra-Textiles/v2/commit/2f8b0ff5babfa4fc42a3425eb96200cd3f68e27d))
* middleware comment ([d1a2ad9](https://github.com/Jaal-Yantra-Textiles/v2/commit/d1a2ad9f3b8699eabcd5590f4543917bb9d2152e))
* **zod:** migrate v3 schemas to v4 to unblock Medusa 2.14.0 boot ([ea900be](https://github.com/Jaal-Yantra-Textiles/v2/commit/ea900be51e3ae7f484354fd2038817958cc42146))
* Minor changes to payments ([a46b7d4](https://github.com/Jaal-Yantra-Textiles/v2/commit/a46b7d44ad711e958f095581fd141344bf98dfd7))
* Minor fixes to product listing and checkout ([ced88e4](https://github.com/Jaal-Yantra-Textiles/v2/commit/ced88e42af345569872d211c221249d0d3153fa1))
* Minor fixes to store ([f6acc35](https://github.com/Jaal-Yantra-Textiles/v2/commit/f6acc350bd0d802e9ed713c9fe75590c2d68c64e))
* Minor product type issues ([3751988](https://github.com/Jaal-Yantra-Textiles/v2/commit/37519881a882bbe7ea741b2e78b2abe3db963a24))
* mobile action z index ([#518](https://github.com/Jaal-Yantra-Textiles/v2/issues/518)) ([d73d523](https://github.com/Jaal-Yantra-Textiles/v2/commit/d73d52326e125456999026a700171ea7a9671c16))
* mobile action z index ([#518](https://github.com/Jaal-Yantra-Textiles/v2/issues/518)) ([d767dff](https://github.com/Jaal-Yantra-Textiles/v2/commit/d767dff77d6901440b81031d554a6521b3cecaf4))
* Mobile product options select showing when there's no options ([e7b1f77](https://github.com/Jaal-Yantra-Textiles/v2/commit/e7b1f77db7c89122ed6b1a99eb4ea09185ab1017))
* **partner-ui:** mount notification bell in main layout ([10519f2](https://github.com/Jaal-Yantra-Textiles/v2/commit/10519f24fcd49464533239047bc6c0ae888372c0)), closes [#188](https://github.com/Jaal-Yantra-Textiles/v2/issues/188)
* move link into popover button ([acc8ee9](https://github.com/Jaal-Yantra-Textiles/v2/commit/acc8ee9eb2c4a4ab48a83b94f2c25d56a83c6a8d))
* **partner-ui:** move notification bell from sidebar to topbar ([dc778b4](https://github.com/Jaal-Yantra-Textiles/v2/commit/dc778b48cbb2a0ac3f8bcba78330b83b50381914)), closes [#189](https://github.com/Jaal-Yantra-Textiles/v2/issues/189)
* nextcookies ([b3495f6](https://github.com/Jaal-Yantra-Textiles/v2/commit/b3495f602a0ff4159598d8bc605ee62ffafea3ae))
* no 404 if empty array in collection route ([17ce168](https://github.com/Jaal-Yantra-Textiles/v2/commit/17ce1684900250f3a602c034a92176cf609efd03))
* **partner-decline:** NOT_FOUND on cross-partner; dispatch bRun in spec ([e880b70](https://github.com/Jaal-Yantra-Textiles/v2/commit/e880b70f5bbb93b3f4976c5c370fb453f15ba2f1))
* not-found classname ([8bf380b](https://github.com/Jaal-Yantra-Textiles/v2/commit/8bf380b423245b3a35a4c17a2487b398c61db14a))
* notes ([a25851f](https://github.com/Jaal-Yantra-Textiles/v2/commit/a25851f99df1ce355def1a3c02f43fb90eddeb0b))
* objectID key ([939a9aa](https://github.com/Jaal-Yantra-Textiles/v2/commit/939a9aa94dc0b4127862ceef45aa899bed9665c0))
* onboarding cta productpage position ([b61593d](https://github.com/Jaal-Yantra-Textiles/v2/commit/b61593d956faf4b2efce4e8c89dfda14a2fad318))
* onboarding middleware ([fe74c6e](https://github.com/Jaal-Yantra-Textiles/v2/commit/fe74c6e9916efe09932c66e56af6244996befb51))
* onboarding order url ([3a42b50](https://github.com/Jaal-Yantra-Textiles/v2/commit/3a42b50e80eba80cab0297c259cb78e74342f27a))
* Only pass region ID when fetching produc ([32f76c3](https://github.com/Jaal-Yantra-Textiles/v2/commit/32f76c35a5252dc9613d4a8ad2d3da85d24782f8))
* optimize checkout layout ([e34b614](https://github.com/Jaal-Yantra-Textiles/v2/commit/e34b614168ebff76ff03a8fc65a2f7d37b18d009))
* optimize images ([410f47f](https://github.com/Jaal-Yantra-Textiles/v2/commit/410f47fa7d6477ec376a9a9784af870d4dab1919))
* optimize middleware ([7fad0fd](https://github.com/Jaal-Yantra-Textiles/v2/commit/7fad0fdfca74ffca7e61289723dc1564782c2122))
* optimize product page static generation ([c7b19de](https://github.com/Jaal-Yantra-Textiles/v2/commit/c7b19dea2e191b24b56427ec1ef733126593b711))
* order confirmation product title ([86fbabc](https://github.com/Jaal-Yantra-Textiles/v2/commit/86fbabcc4d7274234c158171b0ff58ae24ff02c7))
* Out of stock condition ([2c32807](https://github.com/Jaal-Yantra-Textiles/v2/commit/2c32807d47d3d6cff51739a6a422af485405b84d))
* **whatsapp:** outbox pattern + audit row on send failures ([4721937](https://github.com/Jaal-Yantra-Textiles/v2/commit/4721937f63df31b1146896d17997e7a8f586e78e))
* padding, spacing, minor bugs ([f71091b](https://github.com/Jaal-Yantra-Textiles/v2/commit/f71091b7f32eae7ffe6b371765e4b4488d0e481b))
* pass cart id to collection ([6433303](https://github.com/Jaal-Yantra-Textiles/v2/commit/643330311699b7325811e5e75e00450575288635))
* pay full amount with gift cart ([abc2adb](https://github.com/Jaal-Yantra-Textiles/v2/commit/abc2adba69da7bd5602019a7622f848bd37f44b5))
* payment provider ID detection ([179a245](https://github.com/Jaal-Yantra-Textiles/v2/commit/179a245cab4a5efa730381226c647149aea4910a))
* **whatsapp:** pickUrl trims object-branch URLs ([8b7eb87](https://github.com/Jaal-Yantra-Textiles/v2/commit/8b7eb872ca8efbcb93285df485c1c5fa5cafb013))
* **whatsapp:** pin resolved language on new conversation ([d0ee5e8](https://github.com/Jaal-Yantra-Textiles/v2/commit/d0ee5e88fa71a24711446434f70ac52bebe82134))
* prevent double redirect on regionless home ([e857c26](https://github.com/Jaal-Yantra-Textiles/v2/commit/e857c26446e063438cf955281144dbeeffc71dc3))
* price breakdown nudge + moodboard image layers ([040929c](https://github.com/Jaal-Yantra-Textiles/v2/commit/040929c1f49a37c31cb87e185f53c47e91b77f14))
* product page static generation ([bae53b2](https://github.com/Jaal-Yantra-Textiles/v2/commit/bae53b223a83d5f057c606a50ac11d72b1d5a17f))
* product pagination ([1844902](https://github.com/Jaal-Yantra-Textiles/v2/commit/18449025672bd0ff6be84f10495409e54f8d77fc))
* Product types ([fc83e9f](https://github.com/Jaal-Yantra-Textiles/v2/commit/fc83e9fda9242d7f5b96ec99f61a7c21fc4bcab6))
* proper handling of 404 in routes ([e4f6097](https://github.com/Jaal-Yantra-Textiles/v2/commit/e4f609720475732a1d1ce79327c620c7956d7730))
* province required ([99580e6](https://github.com/Jaal-Yantra-Textiles/v2/commit/99580e68706191b11adddfd09e280a62769ab420))
* react version overrides ([3f4b3c0](https://github.com/Jaal-Yantra-Textiles/v2/commit/3f4b3c04b793e45a47d15546b9ff090b34a4c1ba))
* readme spelling ([d7a31a5](https://github.com/Jaal-Yantra-Textiles/v2/commit/d7a31a5380c1603c3b0e279a6cbcdbe687cba67f))
* redirect only when nextUrl exists. resolve [#282](https://github.com/Jaal-Yantra-Textiles/v2/issues/282) ([7126834](https://github.com/Jaal-Yantra-Textiles/v2/commit/7126834dd6793adee699ed694ba3d403cf621a72))
* **jest:** redirect tokenx to a CJS shim (transform-pass-through wasn't enough) ([ba8911c](https://github.com/Jaal-Yantra-Textiles/v2/commit/ba8911c2ab9cb991af3119f3b5e22cb075d8c9e3))
* redirects ([f17a916](https://github.com/Jaal-Yantra-Textiles/v2/commit/f17a91670c41227cd14d3aa8980b6ddb98240085))
* refurnish blob image layers on save + use PUT for existing designs ([c4c7620](https://github.com/Jaal-Yantra-Textiles/v2/commit/c4c7620a5187ddf41b5baa8aad6e1716f102a2ad))
* remove `<a>` from `<Link>`, add prettier dev dep ([292fe9c](https://github.com/Jaal-Yantra-Textiles/v2/commit/292fe9c6535472513732c0f0403be35816bfe540))
* remove card details from order page ([#89](https://github.com/Jaal-Yantra-Textiles/v2/issues/89)) ([979f4e3](https://github.com/Jaal-Yantra-Textiles/v2/commit/979f4e31f375d2e45365b53c551b7aa256382d23))
* **cypress:** remove cypress.json ([e540541](https://github.com/Jaal-Yantra-Textiles/v2/commit/e5405413a58007b3342dbdf2d07da90818c947a3))
* **storefront:** Remove hardcoded USD from design checkout modal ([16234cd](https://github.com/Jaal-Yantra-Textiles/v2/commit/16234cd7c2529ab00c38431cf7b96b43d58cdefa))
* Remove invalid region arg ([5b0c7b0](https://github.com/Jaal-Yantra-Textiles/v2/commit/5b0c7b076066e41d9e5173d187deb20362a7722b))
* Remove region from price calc method ([e2f1207](https://github.com/Jaal-Yantra-Textiles/v2/commit/e2f12071209eb0ba4bf86490056a85e7365c5df0))
* remove store button outline in main nav ([9b23346](https://github.com/Jaal-Yantra-Textiles/v2/commit/9b23346bec21db23549395c21010688dd17826ef))
* remove unused fields when listing shipping options ([#516](https://github.com/Jaal-Yantra-Textiles/v2/issues/516)) ([22d1ed8](https://github.com/Jaal-Yantra-Textiles/v2/commit/22d1ed8fb069c0fee04db0ce4c19c707c1f8c1c7))
* remove unused fields when listing shipping options ([#516](https://github.com/Jaal-Yantra-Textiles/v2/issues/516)) ([18cf288](https://github.com/Jaal-Yantra-Textiles/v2/commit/18cf288d6ae8c11fb98aeca343dc23d946583fbc))
* replace decimal separator in order confirmation ([#425](https://github.com/Jaal-Yantra-Textiles/v2/issues/425)) ([cef8d64](https://github.com/Jaal-Yantra-Textiles/v2/commit/cef8d64f5203a7dca494384b991948ff03a9cb23))
* replace decimal separator in order confirmation ([#425](https://github.com/Jaal-Yantra-Textiles/v2/issues/425)) ([c647213](https://github.com/Jaal-Yantra-Textiles/v2/commit/c647213f52591cbef44e5705b9ce78840ced9a28))
* **mobile:** replace Plus component with raw SVG on centre button ([d2371ee](https://github.com/Jaal-Yantra-Textiles/v2/commit/d2371eea6b49fe105f307398825931e6d4f1eee5))
* reset auth headers if no token ([5edc382](https://github.com/Jaal-Yantra-Textiles/v2/commit/5edc3820662c436dba09d11e6e468f259993a69c))
* reset cart on logout ([3744c57](https://github.com/Jaal-Yantra-Textiles/v2/commit/3744c5722fb5c177fbb1bda00c02edff03b50d25))
* reset meilisearch as the default provider ([bfb5026](https://github.com/Jaal-Yantra-Textiles/v2/commit/bfb50260d6d4cc6426700de67c5698bc00c56475))
* reset search to default ([f246356](https://github.com/Jaal-Yantra-Textiles/v2/commit/f2463563160a30acbf925dd6b3e345bae67c53ab))
* retrieve price type ([3b5eeaa](https://github.com/Jaal-Yantra-Textiles/v2/commit/3b5eeaaa3f995cabe7bfe0995253959c42dbf5b5))
* retrieve price type ([a50bab6](https://github.com/Jaal-Yantra-Textiles/v2/commit/a50bab6da6f5e81f91144d6d02b9c6159841c60f))
* rm /pages ([0dbcd13](https://github.com/Jaal-Yantra-Textiles/v2/commit/0dbcd138282f011df1a57bc9329da2ba0b0e912f))
* rm axios fetch adapter ([b953290](https://github.com/Jaal-Yantra-Textiles/v2/commit/b953290b1ac8608c6c0476d1e753f6bc7f953a1a))
* rm logs ([3ebc057](https://github.com/Jaal-Yantra-Textiles/v2/commit/3ebc05730ff7d68e0b453461662c6d85f30d6785))
* rm obsolete "force-dynamic" ([7f49809](https://github.com/Jaal-Yantra-Textiles/v2/commit/7f4980932711f2612e12ab2a997e053d38b2049d))
* rm POSTGRES_URL ([2e2ef11](https://github.com/Jaal-Yantra-Textiles/v2/commit/2e2ef110a8b99be5c65620a4abecf9dccefedc56))
* rm redirects after signup ([968747e](https://github.com/Jaal-Yantra-Textiles/v2/commit/968747e9944b2e69a0a180f90795a899ab889683))
* rm redundant "use server" ([1cf4f4e](https://github.com/Jaal-Yantra-Textiles/v2/commit/1cf4f4e67d4cdf0c3bedb0d98cf4809a1177e1e6))
* rm unused import ([22a54f4](https://github.com/Jaal-Yantra-Textiles/v2/commit/22a54f431fffaf1a1d070d4f78ac9a93215ac632))
* sale price color ([df5524f](https://github.com/Jaal-Yantra-Textiles/v2/commit/df5524fc91583146b4de2ba9a5fd9608c29b2ade))
* sameAsBilling checkbox ([07f3d82](https://github.com/Jaal-Yantra-Textiles/v2/commit/07f3d8285b9b98c0db2a29d773ee6bd96c7e95aa))
* satisfy the almighty typescript ([13baa49](https://github.com/Jaal-Yantra-Textiles/v2/commit/13baa494b300393d366bca60d3c6ee76a728ebd9))
* searchmodal in safari ([3fbe751](https://github.com/Jaal-Yantra-Textiles/v2/commit/3fbe7516f5aad7b557cca73dd2c506f70d6dc3e5))
* shipping address labels ([d25b29f](https://github.com/Jaal-Yantra-Textiles/v2/commit/d25b29fa0b595bb53f8f9cea6fc59d80c65efefc))
* shipping method ([e0969bb](https://github.com/Jaal-Yantra-Textiles/v2/commit/e0969bb2e6aabf7f3afd06622a985290fa4a9155))
* shipping method selection ([1433801](https://github.com/Jaal-Yantra-Textiles/v2/commit/14338016d7474ae2a320868a3765506cc3fdf6ee))
* show order's payment and fulfillment status ([cb2d68a](https://github.com/Jaal-Yantra-Textiles/v2/commit/cb2d68a794e864172f9778296ebb9af153fe2f7a))
* show proper thumbnails on order overview ([5f48d44](https://github.com/Jaal-Yantra-Textiles/v2/commit/5f48d448c0cd41d563055e186f75425669dc44b2))
* Sign up ([80e94e5](https://github.com/Jaal-Yantra-Textiles/v2/commit/80e94e56f68882de75b890fc3c9a5ca53015a16b))
* signOut redirect bug ([23766a5](https://github.com/Jaal-Yantra-Textiles/v2/commit/23766a548f95902fbc9c5f639d0332b074b10f32))
* sort ([3acd563](https://github.com/Jaal-Yantra-Textiles/v2/commit/3acd56366b6c3da0d1ed72eae78433f0bde40527))
* sort 100 products ([09118b8](https://github.com/Jaal-Yantra-Textiles/v2/commit/09118b855ff42271003d119dc988034e49f9fad6))
* sort options margin ([9bdfeb8](https://github.com/Jaal-Yantra-Textiles/v2/commit/9bdfeb862a279232c1d2b61d23b1edc44396e065))
* sort radio group typing ([87ef903](https://github.com/Jaal-Yantra-Textiles/v2/commit/87ef903c9a2a0f2be9ca24c5bc0cf0d43a541e2e))
* sorting function ([7603fc4](https://github.com/Jaal-Yantra-Textiles/v2/commit/7603fc42c82c570a977bc559727b0972ce30b239))
* **whatsapp:** strip :reminder:DATE suffix from pending_run_id ([414e88a](https://github.com/Jaal-Yantra-Textiles/v2/commit/414e88ab383cdefe4cfafca055aabc2fbf9332e7))
* stripe card details ([b5a8023](https://github.com/Jaal-Yantra-Textiles/v2/commit/b5a8023355794247f7f28ce552ea8778f3f3ee7b))
* stripe checkout issues ([aac4741](https://github.com/Jaal-Yantra-Textiles/v2/commit/aac4741b4c23aad18e2c8f5e97f2c7301d969ca6))
* stripe ready context ([90423c5](https://github.com/Jaal-Yantra-Textiles/v2/commit/90423c59e5e701468a3c83145ae2ae21ec3a8555))
* stripe wrapper ([7b7fc56](https://github.com/Jaal-Yantra-Textiles/v2/commit/7b7fc563472cda1dce57418d909816308b389dd2))
* structure ([ffab067](https://github.com/Jaal-Yantra-Textiles/v2/commit/ffab0671b53f883a2e64b6cbe2af9efc95f855d8))
* subscription upgrade crash + partner notification 404s ([2ddb996](https://github.com/Jaal-Yantra-Textiles/v2/commit/2ddb9964ed2d2f08c541dc3a4351a6aa7669dd5b))
* Subtotal in cart is excl. taxes ([0c3d9f0](https://github.com/Jaal-Yantra-Textiles/v2/commit/0c3d9f00ed53645b5dfcdbd3325d1f3f0d887ac5))
* token types ([769f13b](https://github.com/Jaal-Yantra-Textiles/v2/commit/769f13b96c5595e4f229895abb8a0c59b4e360e7))
* tsc typing errors ([#519](https://github.com/Jaal-Yantra-Textiles/v2/issues/519)) ([4b1368d](https://github.com/Jaal-Yantra-Textiles/v2/commit/4b1368d26ee2a044669d8d10dc02fa6f1acb562f))
* tsc typing errors ([#519](https://github.com/Jaal-Yantra-Textiles/v2/issues/519)) ([014d0d0](https://github.com/Jaal-Yantra-Textiles/v2/commit/014d0d0471e52e4b17e27856fc06b5f25bb1c6f5))
* **zod:** two v4-only crashes uncovered by local boot ([a2716c9](https://github.com/Jaal-Yantra-Textiles/v2/commit/a2716c91e02d6e0b8446eebe0777138f9342ef92))
* type issues ([6bfdea7](https://github.com/Jaal-Yantra-Textiles/v2/commit/6bfdea73b976870836ae96a4b1a99e09521b7484))
* types ([ba71202](https://github.com/Jaal-Yantra-Textiles/v2/commit/ba7120269b289d33316b81e40e224dfb5d609b2f))
* typing for store product params ([#517](https://github.com/Jaal-Yantra-Textiles/v2/issues/517)) ([3aee1fd](https://github.com/Jaal-Yantra-Textiles/v2/commit/3aee1fd7973d259249d55ca85b774647463dc1e3))
* typing for store product params ([#517](https://github.com/Jaal-Yantra-Textiles/v2/issues/517)) ([f5465de](https://github.com/Jaal-Yantra-Textiles/v2/commit/f5465de7fb06baf6528cdb162f83458675f7d616))
* typo ([f38f0a4](https://github.com/Jaal-Yantra-Textiles/v2/commit/f38f0a4429952d2518431a936c4c377feb5eefe2))
* typo ([7f529c6](https://github.com/Jaal-Yantra-Textiles/v2/commit/7f529c6b4153434c73fac54cdc0d0aeadc1a024d))
* typo in get percentage diff ([#531](https://github.com/Jaal-Yantra-Textiles/v2/issues/531)) ([c7499a0](https://github.com/Jaal-Yantra-Textiles/v2/commit/c7499a06c3739ccd8eb10227f32a83996757bc62))
* **backend:** unblock Railway builds by clearing 3 TS errors on main ([103f093](https://github.com/Jaal-Yantra-Textiles/v2/commit/103f0931e01be13add5efccf801875a8f97955f5)), closes [#183](https://github.com/Jaal-Yantra-Textiles/v2/issues/183) [#192](https://github.com/Jaal-Yantra-Textiles/v2/issues/192)
* undo img size ([09c52e5](https://github.com/Jaal-Yantra-Textiles/v2/commit/09c52e57646010acf295a98c603c12c961244b7d))
* **e2e:** Update data-testid locators to correct spots, add additional data-testid locators ([7e27779](https://github.com/Jaal-Yantra-Textiles/v2/commit/7e2777902595c45e1e840e9dc1ccf922cc2eac66))
* update default BACKEND_URL ([eff86ec](https://github.com/Jaal-Yantra-Textiles/v2/commit/eff86ec318745053cf46d0c6d77bfcb865637cf3))
* **e2e:** update docs with env instructions and update default .env.example values ([1c4458d](https://github.com/Jaal-Yantra-Textiles/v2/commit/1c4458d2db6a948d83c7b6072203725215c5a910))
* update e2e test runner ([6547d6b](https://github.com/Jaal-Yantra-Textiles/v2/commit/6547d6b3c2d8d99ceff13d9fc7f519ad2e70048f))
* update featured products on region change ([10cfdfd](https://github.com/Jaal-Yantra-Textiles/v2/commit/10cfdfd04a84aba5ba1b3ca82d4c40bb80613f0d))
* update gitignore for IDEs ([b10a8cc](https://github.com/Jaal-Yantra-Textiles/v2/commit/b10a8ccf9c154c3af3e5a3d577b1161cb7cf4b4b))
* **partner-ui:** update inventory route paths and fallback to stocked_quantity ([90a634d](https://github.com/Jaal-Yantra-Textiles/v2/commit/90a634dbd1365120fb22514805975330ed215147))
* Update lockfile to include the latest rc ([0f8863f](https://github.com/Jaal-Yantra-Textiles/v2/commit/0f8863f746177ead25731e26aceaf7ac87e16dde))
* update README ([#6](https://github.com/Jaal-Yantra-Textiles/v2/issues/6)) ([9cf7561](https://github.com/Jaal-Yantra-Textiles/v2/commit/9cf7561f63098ffd4839006bfca2e8a6489f5c2c))
* update use of `@medusajs/medusa-js` ([#15](https://github.com/Jaal-Yantra-Textiles/v2/issues/15)) ([f12d32a](https://github.com/Jaal-Yantra-Textiles/v2/commit/f12d32ab6badb78ba87e422a574fc09bc6e618bb))
* upload thumbnail to S3 instead of sending data URL in design payload ([cc74764](https://github.com/Jaal-Yantra-Textiles/v2/commit/cc747647c600cb668ed10540a3fa2b390985c352))
* **scripts:** use --no-track and detect upstream-name mismatch ([4cae7aa](https://github.com/Jaal-Yantra-Textiles/v2/commit/4cae7aacaacd46050c511be3d43b11a5aed4825c))
* **middleware:** Use exact match for country code detection ([ed07f79](https://github.com/Jaal-Yantra-Textiles/v2/commit/ed07f79e07eef6c974dd57639646a91e8256d7de))
* use listCartOptions instead of list ([ce26793](https://github.com/Jaal-Yantra-Textiles/v2/commit/ce2679314405d0e08c1653f4bf1e6f8cfde65031))
* Use option IDs instead of titles ([ce46b6f](https://github.com/Jaal-Yantra-Textiles/v2/commit/ce46b6f5efb6dfbd34edf694c4cb478bb6ae2af2))
* **admin:** use react-router Link for customer link in abandoned cart detail ([d6e12b8](https://github.com/Jaal-Yantra-Textiles/v2/commit/d6e12b8db566563d69ca26b6dde2a4be94566de9))
* **admin:** use replace navigation after dashboard delete ([4f2b523](https://github.com/Jaal-Yantra-Textiles/v2/commit/4f2b52316b00ec762c875f51bfb1706e9e2c486e))
* use tag_ids instead of tags ([be62829](https://github.com/Jaal-Yantra-Textiles/v2/commit/be6282927b1ddafbe4b8f57e92d37c88c754f3f4))
* use tag_ids instead of tags ([#376](https://github.com/Jaal-Yantra-Textiles/v2/issues/376)) ([15c9692](https://github.com/Jaal-Yantra-Textiles/v2/commit/15c969228ef9edfe3a514f25137c1bbf129bdad3))
* **admin:** wire abandoned-carts FilterMenu values into the API call ([5e7354b](https://github.com/Jaal-Yantra-Textiles/v2/commit/5e7354bd279e62b06e70f25fd6ab7ccafda5ebc0))


### chore

* **backend:** upgrade Medusa from 2.13.6 to 2.14.0 ([e54043f](https://github.com/Jaal-Yantra-Textiles/v2/commit/e54043f333b25d8b3977140a7eb67414e47db94f))


### Features

* account and orders ([9b4b213](https://github.com/Jaal-Yantra-Textiles/v2/commit/9b4b2135e7306e887fd15ba23e54035629cff715))
* **backend/scripts:** add --new-branch flag to commit.sh and enhance push.sh with PR support ([55f64b1](https://github.com/Jaal-Yantra-Textiles/v2/commit/55f64b153f29ec4ecfdcce87441fa7211a5847fb))
* **partner-ui-i18n:** add --subsection support to translation script ([3f03bf0](https://github.com/Jaal-Yantra-Textiles/v2/commit/3f03bf000c9aaec420a3b442726522887c862c25))
* **google-merchant:** add actionable error classification and retry UI for preview failures ([fa2fa4d](https://github.com/Jaal-Yantra-Textiles/v2/commit/fa2fa4d5244208aa27ba37e21a23c260b5b48052))
* Add address handling with v2 API ([eb82a23](https://github.com/Jaal-Yantra-Textiles/v2/commit/eb82a235386632279c62980495d5d4755c034f9c))
* add App router and layout ([3ccbfc2](https://github.com/Jaal-Yantra-Textiles/v2/commit/3ccbfc2eb9ad8461b1c5a9f146833fe15ddf9c69))
* **stats:** add Cart Recovery dashboard powered by new cart_recovery_stats op ([eb6a74a](https://github.com/Jaal-Yantra-Textiles/v2/commit/eb6a74a2b08a78b063c99ab0ed092d3e1c9d4391))
* add collection filtering ([eedb4a4](https://github.com/Jaal-Yantra-Textiles/v2/commit/eedb4a4e462999b41b626eeed6cffe6d8edab894))
* **i18n:** add DashScope Qwen API support for translation script ([ec502da](https://github.com/Jaal-Yantra-Textiles/v2/commit/ec502dae16c35d2fa6594bd7d3cbe33e5623f8e2))
* **e2e:** add data seeding for giftcards and discounts, update user seeding ([8613b59](https://github.com/Jaal-Yantra-Textiles/v2/commit/8613b59a2fd1416712cacf87bebbc6e62873d10e))
* **google-merchant:** add data source management and existing product import ([c23e4ee](https://github.com/Jaal-Yantra-Textiles/v2/commit/c23e4ee8156026586b1a0efed56a8411bb81c215))
* **e2e:** add data-testids for discount related parts in checkout ([614b161](https://github.com/Jaal-Yantra-Textiles/v2/commit/614b161b983d9a52c544ebde1b2b3e1c399ef057))
* **e2e:** add data-testids to search components ([f270ff2](https://github.com/Jaal-Yantra-Textiles/v2/commit/f270ff2727181b3dc88b0093c7843896dfab16bb))
* Add debug mode to SDK ([9d8da89](https://github.com/Jaal-Yantra-Textiles/v2/commit/9d8da8974e6367b1fe58bbb14ce090abcc5554ad))
* **messaging:** add design + task pickers to payment-from-message modal ([50b1e87](https://github.com/Jaal-Yantra-Textiles/v2/commit/50b1e874c654c092f59354715cd853e222a7982c))
* **whatsapp-flow:** add design lookup and improve id validation in partner run flow ([48ccbd8](https://github.com/Jaal-Yantra-Textiles/v2/commit/48ccbd8ed84464de1533dcebaf18fecf79de6c29))
* add disable options on product page while loading ([9d13664](https://github.com/Jaal-Yantra-Textiles/v2/commit/9d136641646cda0d35b281ea7faa111f941dfc31))
* **production-runs:** add dispatch state guard and cost type handling ([5b159ef](https://github.com/Jaal-Yantra-Textiles/v2/commit/5b159ef4da9cfb0885cbf663b22e1f2a265cf66a))
* **website:** add domain alias management for storefront resolution ([2bceb8f](https://github.com/Jaal-Yantra-Textiles/v2/commit/2bceb8f182542a455a2ca4f769ef3fb978b18593))
* **media:** add drag-and-drop upload and date picker to media upload form ([e3e84b2](https://github.com/Jaal-Yantra-Textiles/v2/commit/e3e84b22b27069795483eca91df73dfea01f63de))
* add educational comments to api endpoints ([4673b59](https://github.com/Jaal-Yantra-Textiles/v2/commit/4673b596fb636dbdba4c0a218e2b288e27fa5d4b))
* add environment variables for S3 setup on Cloud ([#526](https://github.com/Jaal-Yantra-Textiles/v2/issues/526)) ([66f8fee](https://github.com/Jaal-Yantra-Textiles/v2/commit/66f8feeef2443e885cf6de4f4a1f8b15d832a5eb))
* add error handling on dynamic pages ([7d5d425](https://github.com/Jaal-Yantra-Textiles/v2/commit/7d5d425ae989f15ebfad65a9f3d2fd25e3a8f0c7))
* add feature toggle - product by handle ([b8efac8](https://github.com/Jaal-Yantra-Textiles/v2/commit/b8efac88c3e6ad9df701a298b302d92e2ad6bbd1))
* add feature toggle to all product fetches ([415a1c7](https://github.com/Jaal-Yantra-Textiles/v2/commit/415a1c78d2ad39aa42619f789be9274485ce3bd1))
* add free shipping nudge component ([74f9231](https://github.com/Jaal-Yantra-Textiles/v2/commit/74f9231b464a3a40d47c7965cf1d4af5a476db08))
* **google:** add full-jitter retry helper and wrap Google API calls ([9162f96](https://github.com/Jaal-Yantra-Textiles/v2/commit/9162f960bd98be619f0e35a33b1b6bbd5f00cd0c))
* **google-merchant:** add GCP project registration for Merchant Center accounts ([1ebbec6](https://github.com/Jaal-Yantra-Textiles/v2/commit/1ebbec6c456fa5b742bdbd042adaa630fd08177c))
* **social-platforms:** add Google Business Manager — OAuth, bindings, encrypted creds ([625e9ae](https://github.com/Jaal-Yantra-Textiles/v2/commit/625e9ae7069eb44f79e4c6b5b1562329fca08d1c))
* **partner-ui:** add Hindi language support and preferred_language field ([520fdde](https://github.com/Jaal-Yantra-Textiles/v2/commit/520fdded9ba27a931df130d7f66050c6892a41a7))
* **whatsapp:** add image mode to send-whatsapp operation and generate-partner-deeplink operation ([61ac96d](https://github.com/Jaal-Yantra-Textiles/v2/commit/61ac96dd8644b1e8c6dcb40b18ce73294618ab57))
* **google-merchant:** add import existing listings and bulk sync functionality ([d3d7f06](https://github.com/Jaal-Yantra-Textiles/v2/commit/d3d7f063ad1a4a11816a6e46d532e39231df46d6))
* **profile:** add language selection to edit profile form ([777f9dd](https://github.com/Jaal-Yantra-Textiles/v2/commit/777f9dda67a073a5767dc75a3c22acc6b24863e3))
* **partner-ui:** add location edit route and product variant media route ([d2aceed](https://github.com/Jaal-Yantra-Textiles/v2/commit/d2aceedafc15db6fae3ae26e46058824712bf17a))
* **workflow:** add meilisearch config and initialization ([98b8ece](https://github.com/Jaal-Yantra-Textiles/v2/commit/98b8ecebf3b9da567878588ccfbf192ae583b123))
* add meilisearch support ([0d1796a](https://github.com/Jaal-Yantra-Textiles/v2/commit/0d1796a17c643b73138028a808b14d81a3bded65))
* add meta imgs ([e8f96fa](https://github.com/Jaal-Yantra-Textiles/v2/commit/e8f96fafb68180d6dfcea2ca2b67d69c632b3e63))
* **partner-ui:** add metadata/edit routes for product variants, orders, categories, collections, and product types ([30665e4](https://github.com/Jaal-Yantra-Textiles/v2/commit/30665e4aac8fe2ab0fc961e8c02a6422573fbbfd))
* **admin:** add misconfiguration guards for stats panels ([bc2225b](https://github.com/Jaal-Yantra-Textiles/v2/commit/bc2225b2b8a829335d383c02efedfa83e643dd89))
* **production-runs:** add multi-language WhatsApp reminder templates and send-time language resolution ([3befcd6](https://github.com/Jaal-Yantra-Textiles/v2/commit/3befcd69dbefcd9da8dc4a8e182d60e027f4d292))
* add onboarding cat to product page ([9cccdf1](https://github.com/Jaal-Yantra-Textiles/v2/commit/9cccdf10b5ab5d478877931e8489f919d9dcffec))
* **e2e:** add orders page fixture ([f66f863](https://github.com/Jaal-Yantra-Textiles/v2/commit/f66f86326b4601d427d7bc04995f6857837279d7))
* **designs:** add parent run detection and dispatch logic for production runs ([f51a1c8](https://github.com/Jaal-Yantra-Textiles/v2/commit/f51a1c8797e929bb327fa405732db05d3cfa7960))
* add Partner Showcase section to homepage ([293fea6](https://github.com/Jaal-Yantra-Textiles/v2/commit/293fea62e2e1556eb9bc8aa8e7124798bb3f6695))
* add product category support ([773562e](https://github.com/Jaal-Yantra-Textiles/v2/commit/773562e1262dd32c9a1b3b4daf2224e119ac6092))
* **google-merchant:** add product takeover from Merchant Center UI ([fb61d42](https://github.com/Jaal-Yantra-Textiles/v2/commit/fb61d424b0bd4791448185a5f345544cc5dd703b))
* **whatsapp:** add production run reminder flows with per-day dedup and age labels ([16ff62a](https://github.com/Jaal-Yantra-Textiles/v2/commit/16ff62ad17d6d895ba52a14f1440b2935ba16ae3))
* **partner-ui:** add profile edit route and admin language management ([5b7c38e](https://github.com/Jaal-Yantra-Textiles/v2/commit/5b7c38ec293ac1876fe31c205a47f8e1341113df))
* **products:** add quick product creation flow for partners ([b909597](https://github.com/Jaal-Yantra-Textiles/v2/commit/b909597692c589a6c3f17cab15c74a0e5eec43bd))
* **scripts:** add reprovision-partner-storefront for targeted recovery ([d3fdb25](https://github.com/Jaal-Yantra-Textiles/v2/commit/d3fdb252e49f114259c5a37a0471ebc0b2da8257))
* add return types and category list to lib/data ([584c189](https://github.com/Jaal-Yantra-Textiles/v2/commit/584c1899be2f093a4880381dc00b1613c706401a))
* **e2e:** add search fixtures ([8816698](https://github.com/Jaal-Yantra-Textiles/v2/commit/8816698b934531cf10f35a2f76b3f6e4c15005c2))
* **stats:** add skeleton loading states for dashboard panels and detail page ([24dc1bb](https://github.com/Jaal-Yantra-Textiles/v2/commit/24dc1bb08dac29fedc7bb794f63446a109dda4f0))
* **config:** add stats module to production configuration ([941db88](https://github.com/Jaal-Yantra-Textiles/v2/commit/941db887899622baa4f9f972b293005ae0aa894b))
* **stats:** add stats panel extension and server-side data injection ([7b69504](https://github.com/Jaal-Yantra-Textiles/v2/commit/7b69504a44734ff3438f5a5e2a5c631ac7900413))
* add subcategory support ([01d32b2](https://github.com/Jaal-Yantra-Textiles/v2/commit/01d32b201f1351376516b78ad51cc646db001432))
* Add support for medusa payments ([73d9d81](https://github.com/Jaal-Yantra-Textiles/v2/commit/73d9d813715fe58bcb0563d98151b1775c315dc9))
* Add support for publishable key ([b5a806b](https://github.com/Jaal-Yantra-Textiles/v2/commit/b5a806bd79307377374d09e2e481661ad1a236e0))
* **google-merchant:** add sync jobs management and account editing ([7ab9927](https://github.com/Jaal-Yantra-Textiles/v2/commit/7ab9927757fe816887911f68de4e23d3cc73e8bd))
* **production-runs:** add task management hooks and update design task editing ([d91618e](https://github.com/Jaal-Yantra-Textiles/v2/commit/d91618e1f9c9c479c575ce5e70881de26f231893))
* add test-e2e command ([b324231](https://github.com/Jaal-Yantra-Textiles/v2/commit/b3242311e8d50bef7bab8a04dfd2cc1d1560b132))
* Add the cart complete call ([4e85fb8](https://github.com/Jaal-Yantra-Textiles/v2/commit/4e85fb8ed11ef6fe1b58d5153e91c14049027970))
* **google-merchant:** add token refresh functionality and health status display ([6591a5e](https://github.com/Jaal-Yantra-Textiles/v2/commit/6591a5e1ea81d4f83db33dc69b3cc8b5b39abae0))
* **backend,storefront:** add transfer cart on register and login ([256137c](https://github.com/Jaal-Yantra-Textiles/v2/commit/256137c7b9a189a0dc806c8bff8666015f0f6c6c))
* add updateDesign server action for PUT /store/custom/designs/:id ([2cfaec4](https://github.com/Jaal-Yantra-Textiles/v2/commit/2cfaec4b0c6cdfa0701f62691e93601aaaadcfe4))
* **partner:** add vercel_linked flag to gate storefront backfill ([70d874f](https://github.com/Jaal-Yantra-Textiles/v2/commit/70d874f8c6d96622ad514ad13e2faaa760a825b9))
* **social-platforms:** add WhatsApp Business Account ID and routing fields ([851212d](https://github.com/Jaal-Yantra-Textiles/v2/commit/851212d231e7676a40a0d2b7bbb19c2e1c0e72c5))
* **visual_flows:** add WhatsApp template language auditing and partner preference resolution ([dc492e7](https://github.com/Jaal-Yantra-Textiles/v2/commit/dc492e700bd80546a781cc8861c4e45641979b66))
* added no results state ([3bdc0ba](https://github.com/Jaal-Yantra-Textiles/v2/commit/3bdc0baf6ba5d3a032e89000dfd919c773b96a4c))
* **messaging:** admin "Create payment request from this message" ([942ee09](https://github.com/Jaal-Yantra-Textiles/v2/commit/942ee090df055da0bf8a51c164f1c37feb50b35f))
* **admin/production-runs:** allow admin cost field edits post-acceptance ([a584f51](https://github.com/Jaal-Yantra-Textiles/v2/commit/a584f510fd5ea1903be56b3a8fa914f5981a8aa5))
* axios fetch adapter ([9eeeb1d](https://github.com/Jaal-Yantra-Textiles/v2/commit/9eeeb1d6e2c85b218650a1bfc45a61a853d982a6))
* **marketing:** brands_live from websites + projected GMV ([52f3705](https://github.com/Jaal-Yantra-Textiles/v2/commit/52f37059a9b61665fdd4c89241c4676ccebaa1e1))
* **whatsapp:** bump reminder templates to _v2 with IMAGE header + uploader ([4822ff6](https://github.com/Jaal-Yantra-Textiles/v2/commit/4822ff61dc314f1f3bea1bc198bf3c29ddbb13c1)), closes [#164](https://github.com/Jaal-Yantra-Textiles/v2/issues/164)
* cache get functions in lib/data ([8423f57](https://github.com/Jaal-Yantra-Textiles/v2/commit/8423f575048bb73818ab3fc57707d0b5d7fd4c83))
* Changes to support selecting a shipping address and delivery ([8d85541](https://github.com/Jaal-Yantra-Textiles/v2/commit/8d85541eb240ae86c30525b23d55ba0eb14d958c))
* checkmarks on card form validation ([faa65e2](https://github.com/Jaal-Yantra-Textiles/v2/commit/faa65e21197ded249a4c33e928a500a19603e45c))
* Checkout flow w. prices and manual payment provider ([#7](https://github.com/Jaal-Yantra-Textiles/v2/issues/7)) ([79d8778](https://github.com/Jaal-Yantra-Textiles/v2/commit/79d8778132bfdc552110003299df5c6dc9666a64))
* **admin:** consolidate abandoned-carts filters into FilterMenu ([a18a0bb](https://github.com/Jaal-Yantra-Textiles/v2/commit/a18a0bb2eaebcde67eac1ee29a366edcf244087c))
* **ad-planning:** consult synced Google Ads campaigns in attribution ([bb0f8f1](https://github.com/Jaal-Yantra-Textiles/v2/commit/bb0f8f16a020b2560273745be57062305e4fdc0d))
* **ad-planning:** conversion detail page with Google Ads upload status + retry ([0b846d8](https://github.com/Jaal-Yantra-Textiles/v2/commit/0b846d8183c965840c61a03b0e8c240531eabc39))
* convert index and layout ([ff4cc73](https://github.com/Jaal-Yantra-Textiles/v2/commit/ff4cc73cd56178c0dd1c445894d71ff1ccc2f25d))
* core support, minor fixes ([3d6a460](https://github.com/Jaal-Yantra-Textiles/v2/commit/3d6a46018929d043da0832826de23374b93ca21e))
* default region from env ([762039f](https://github.com/Jaal-Yantra-Textiles/v2/commit/762039fea96b941b53c969624a9a5669560ea10a))
* **backend:** enable Medusa 2.14 optional packages + loyalty plugin ([5f6c598](https://github.com/Jaal-Yantra-Textiles/v2/commit/5f6c59894a9b974de709debd97c376f04adb4253))
* **whatsapp-webhook:** enhance logging and parsing for new message types ([1c233d4](https://github.com/Jaal-Yantra-Textiles/v2/commit/1c233d4429f2616f7cba4c193b3ba24270e958ad))
* **admin:** enhance social platform edit form with encrypted secret preservation and three-way boolean merge ([5261c23](https://github.com/Jaal-Yantra-Textiles/v2/commit/5261c231d4bec39f4391dd3137cf5c0729b066c3))
* **partner-store-products:** expose region-scoped price rules in product and variant responses ([13ae515](https://github.com/Jaal-Yantra-Textiles/v2/commit/13ae515bf63bd1b89e5b9a8a7237f18dbb912639))
* fetch dynamic prices on static product pages ([107f180](https://github.com/Jaal-Yantra-Textiles/v2/commit/107f180791baa890be9e162bb0dd2e21e050f501))
* filter draft products ([8bb6a23](https://github.com/Jaal-Yantra-Textiles/v2/commit/8bb6a232b0c10742feff9020a836fa542aa48a74))
* Fix customer authentication to work with v2 ([a7c453b](https://github.com/Jaal-Yantra-Textiles/v2/commit/a7c453be8366cc22674fdf81c846a75f35d9eb53))
* **abandoned-carts:** fix filter wiring + add visitor intent scoring ([436fab9](https://github.com/Jaal-Yantra-Textiles/v2/commit/436fab9e6fcece91d0bf187f5b4ae1ae64e39a82))
* Fixes and changes to the checkout page ([564371a](https://github.com/Jaal-Yantra-Textiles/v2/commit/564371a3d538468e3e52e66c64a623a7f96218cb))
* foramted address ([1a9eae1](https://github.com/Jaal-Yantra-Textiles/v2/commit/1a9eae10be235693b7882d3d3b191bae6d2d8950))
* **ad-planning:** goals admin UI with per-goal Google Ads mapping ([75f4062](https://github.com/Jaal-Yantra-Textiles/v2/commit/75f4062e364f54991f8c67b5c74b977d117df5a7))
* **forms:** guide dashboard, share-with-partner, segment locations ([054e756](https://github.com/Jaal-Yantra-Textiles/v2/commit/054e756cd18d6d45f2dd5d66072d261a1f6c2b73))
* handle free shipping in cart display ([#508](https://github.com/Jaal-Yantra-Textiles/v2/issues/508)) ([5d95aa0](https://github.com/Jaal-Yantra-Textiles/v2/commit/5d95aa0e8def272f4a53805484d7ed6ec7e5a034))
* handle free shipping in cart display ([#508](https://github.com/Jaal-Yantra-Textiles/v2/issues/508)) ([0ad5a8f](https://github.com/Jaal-Yantra-Textiles/v2/commit/0ad5a8feb95413c453fd5a841985241cf14bd305))
* has missing inventory, fix responsive ui ([9fbbf35](https://github.com/Jaal-Yantra-Textiles/v2/commit/9fbbf352d8d273d52891cd7d0e7001d9a29a39d6))
* **admin:** implement abandoned carts API hooks and admin routes ([cf23a7c](https://github.com/Jaal-Yantra-Textiles/v2/commit/cf23a7ca22d5e05368adcd5e84d1ef1df28a0190))
* **partner-portal:** implement AI-powered quick product creation with usage tracking ([47d3d65](https://github.com/Jaal-Yantra-Textiles/v2/commit/47d3d65064fede8b3347081bfee2a55255bb0120))
* **google-merchant:** implement product import workflow with preview and commit ([53871fc](https://github.com/Jaal-Yantra-Textiles/v2/commit/53871fc086fbde327d1f2c1833f685641251ff7d))
* Improve error reporting by adding resource ([8d71fc3](https://github.com/Jaal-Yantra-Textiles/v2/commit/8d71fc38941e671393075d31622b6981389af919))
* **partners:** in-app notification feed scoped by receiver_id ([4a39c72](https://github.com/Jaal-Yantra-Textiles/v2/commit/4a39c72ccecb98c479b39e7b9ca95a289b1b4eed))
* **flow-seeding:** include canvas_state in seeded flow definitions ([7c2c77b](https://github.com/Jaal-Yantra-Textiles/v2/commit/7c2c77bba292e1a1ee6e0529d8be001053a0a25a))
* **google-merchant:** integrate Google Merchant Center module with admin UI and API ([263c1aa](https://github.com/Jaal-Yantra-Textiles/v2/commit/263c1aa7aa9cb0ddef2fe4ca97a1c7b08e5ab714))
* **stats:** integrate stats module and visual flows analytics operations ([1a8f009](https://github.com/Jaal-Yantra-Textiles/v2/commit/1a8f009718500c1469da73b502e09f5000a911ff))
* language selector ([693521c](https://github.com/Jaal-Yantra-Textiles/v2/commit/693521c23107e6d096f484eacb02cfcdeb806408))
* Make cart v2 compatible ([69fd930](https://github.com/Jaal-Yantra-Textiles/v2/commit/69fd930da1f8e350c22b67edf8add6a9ea049171))
* Make region, collections, categories, and products v2 compatible ([f9a5193](https://github.com/Jaal-Yantra-Textiles/v2/commit/f9a51936879b113a0e10598cf8b23602cdd24151))
* **whatsapp:** media-header reminder templates + dynamic per-send image ([5ccfff2](https://github.com/Jaal-Yantra-Textiles/v2/commit/5ccfff28a049dc7d7ba7595907e5ede8da18909d))
* **marketing:** metrics gains gmv + new websites endpoint ([4a5ef43](https://github.com/Jaal-Yantra-Textiles/v2/commit/4a5ef43c9bbea752a0ce18b9440a63a725dce112))
* migrate 404 ([50152fd](https://github.com/Jaal-Yantra-Textiles/v2/commit/50152fd057707a6091a8b3db369e587e60942105))
* migrate cart ([961f12d](https://github.com/Jaal-Yantra-Textiles/v2/commit/961f12dc257ee4d0bf8766a32b2f085dcd2c3e43))
* migrate checkout ([1fa7b04](https://github.com/Jaal-Yantra-Textiles/v2/commit/1fa7b04d461e6d2423e0fc2b2a3ad80c98399576))
* migrate collections ([78377c2](https://github.com/Jaal-Yantra-Textiles/v2/commit/78377c2b2fa62591a059e451d49cdd2b2c201678))
* **google_merchant:** migrate from productInputs to products API and infer countries ([7160ecc](https://github.com/Jaal-Yantra-Textiles/v2/commit/7160ecc06ee54381d241fddf037e2333238c8116))
* migrate store ([570a482](https://github.com/Jaal-Yantra-Textiles/v2/commit/570a4824ab6df8deb7cfe7ce0ab320fa6dea122a))
* onboarding flow ([3c3745c](https://github.com/Jaal-Yantra-Textiles/v2/commit/3c3745c7adad4d7ee6ccbce083c5e289364d4255))
* open pickup method if selected on initial render ([b42d1f3](https://github.com/Jaal-Yantra-Textiles/v2/commit/b42d1f3dbdce9020f0c23bf1151ba604904097c1))
* options on product page ([1d30404](https://github.com/Jaal-Yantra-Textiles/v2/commit/1d30404f7133df8977cba0a64584a07cffc5f2a4))
* order pages ([45a07b7](https://github.com/Jaal-Yantra-Textiles/v2/commit/45a07b7b45b90e19b8759d4a12f929bcfc4bd472))
* order transfers  ([#411](https://github.com/Jaal-Yantra-Textiles/v2/issues/411)) ([414a2a2](https://github.com/Jaal-Yantra-Textiles/v2/commit/414a2a2cc798c173c031fe1e6f0f37582c4c1dd2))
* **whatsapp:** partner payment status flow — events, templates, seed ([d233b76](https://github.com/Jaal-Yantra-Textiles/v2/commit/d233b76e009e09e2d377a6eb735643c2c2c728b4)), closes [#178](https://github.com/Jaal-Yantra-Textiles/v2/issues/178) [#179](https://github.com/Jaal-Yantra-Textiles/v2/issues/179)
* **visual-flows:** partner-targeted notifications + local test script ([51c5388](https://github.com/Jaal-Yantra-Textiles/v2/commit/51c5388b9b4222a1d6a64ecb57a330d3f288a918))
* **whatsapp:** partners can upload to shared folders silently and query open work ([4ec187c](https://github.com/Jaal-Yantra-Textiles/v2/commit/4ec187c92aeaf4b93cb7d5f54f83713e0d91463d))
* **marketing:** per-domain marketing endpoints + Forms seed script ([32903e6](https://github.com/Jaal-Yantra-Textiles/v2/commit/32903e6d1ad006ea0b427b26f522bca434f6ba84))
* **websites:** per-website analytics provider config ([4dbb284](https://github.com/Jaal-Yantra-Textiles/v2/commit/4dbb28490510039fd40609576b2a058b86cbec6c))
* **forms:** pre-launch hardening — auth, idempotency, rate limit, ops ([7669777](https://github.com/Jaal-Yantra-Textiles/v2/commit/766977721b029b6278fac6f1d2f377d599768b37)), closes [#35](https://github.com/Jaal-Yantra-Textiles/v2/issues/35)
* pricing modul in products route ([80cf8ba](https://github.com/Jaal-Yantra-Textiles/v2/commit/80cf8ba3c7e6d862732c66e4b1ddf02d4a387c41))
* pricing module in categories and collections ([cc1cc2e](https://github.com/Jaal-Yantra-Textiles/v2/commit/cc1cc2ebd3d286602a6079f7ecc04886bd461e5b))
* product module ([6b684dd](https://github.com/Jaal-Yantra-Textiles/v2/commit/6b684ddcd1c57b711b397199b77c225a07a8d191))
* product page ([b2df1de](https://github.com/Jaal-Yantra-Textiles/v2/commit/b2df1def4f7f6fac51043b9aa557a0b1b81a2321))
* **google-merchant:** refactor auth flow and add batch variant pricing support ([9d66a67](https://github.com/Jaal-Yantra-Textiles/v2/commit/9d66a6727ffdc765bbc85ea29f045c14b76b67ee))
* related products skeleton ([f4663f2](https://github.com/Jaal-Yantra-Textiles/v2/commit/f4663f21986f0a000ccbbe477540a3f897d8afbb))
* **admin:** replace has_shipping filter with has_region for abandoned carts ([099b6e6](https://github.com/Jaal-Yantra-Textiles/v2/commit/099b6e659e1b1bc3b406055eae2a2cc7e3b213dd))
* Replace local SDK with js-sdk and replace all relevant types ([5577f80](https://github.com/Jaal-Yantra-Textiles/v2/commit/5577f80dc2b2f1f71348f56b8b0fd4a3f9fc31e7))
* **design-editor:** replace rectangle placeholder with fashion flat croquis ([ac679eb](https://github.com/Jaal-Yantra-Textiles/v2/commit/ac679ebf38091f86e9932d43dc862bc3b95d1bf2)), closes [#f7f8](https://github.com/Jaal-Yantra-Textiles/v2/issues/f7f8)
* **google-merchant:** replace window.confirm with usePrompt for all user confirmations ([5f18f7f](https://github.com/Jaal-Yantra-Textiles/v2/commit/5f18f7f8a5108d45b53a296d29319afd0c1b38dd))
* require publishable keys to run store endpoints ([3645882](https://github.com/Jaal-Yantra-Textiles/v2/commit/3645882a248f3be04b04b7bc18d953c54c4ae1bc))
* reset onboaridng on completion ([2fe7b12](https://github.com/Jaal-Yantra-Textiles/v2/commit/2fe7b12b9374f0333f474d301dfc85471075190e))
* **partner-ui:** rewire notification bell to partner-scoped API ([2df7bd7](https://github.com/Jaal-Yantra-Textiles/v2/commit/2df7bd7b3c3e924b3ed64998f742729544274aeb)), closes [#187](https://github.com/Jaal-Yantra-Textiles/v2/issues/187)
* **storefront:** Show design estimates in customer's local currency ([b39dd06](https://github.com/Jaal-Yantra-Textiles/v2/commit/b39dd06e80d933339d683c2713dc62a138d06d2b))
* **admin:** show synced Google Ads data on the GBM panel ([c90ed6c](https://github.com/Jaal-Yantra-Textiles/v2/commit/c90ed6c462916edbcc24bbb4c74a378ca018d85f))
* **storefront:** stamp visitor_id on cart at first add-to-cart ([42afd23](https://github.com/Jaal-Yantra-Textiles/v2/commit/42afd23a3eb7ee3b68062c00d3a124576686fa71))
* support calculated SO at checkout ([#436](https://github.com/Jaal-Yantra-Textiles/v2/issues/436)) ([4b1691e](https://github.com/Jaal-Yantra-Textiles/v2/commit/4b1691e8a0e57bcc7b612ca48e57672244050f3d))
* **visual-flows:** support replaying event_name for wildcard flows ([0f4681f](https://github.com/Jaal-Yantra-Textiles/v2/commit/0f4681f4971850e3f85eb634a05801937dd83302))
* **google-ads:** sync customers, campaigns, ad groups into local tables ([904eb85](https://github.com/Jaal-Yantra-Textiles/v2/commit/904eb859e6101f39f9385f641c99526e3f956a4d))
* **forms:** tour wizard polish + email confirmation + guide availability ([8e2ed6b](https://github.com/Jaal-Yantra-Textiles/v2/commit/8e2ed6b6d41787e1d1e97f93526fe8587259c9a6))
* **forms:** tour-type forms with itinerary planner + GYG xlsx import ([75161de](https://github.com/Jaal-Yantra-Textiles/v2/commit/75161de987e3ebdaade542bc43119c7eb86993c5))
* **google-ads:** UI for platform-level conversion-upload defaults ([27a335b](https://github.com/Jaal-Yantra-Textiles/v2/commit/27a335b93239aeb2412c656409fca4ee1ed47e03))
* **e2e:** update address modal and add data-testid locators ([a74289c](https://github.com/Jaal-Yantra-Textiles/v2/commit/a74289c248f46a9a2c7f93c5fd23dd58bba4805f))
* update api call for new category structure ([a917741](https://github.com/Jaal-Yantra-Textiles/v2/commit/a917741945c131571261d606ec0342ef45cdc96b))
* **e2e:** update data-testids for order related components ([33e0153](https://github.com/Jaal-Yantra-Textiles/v2/commit/33e0153169322cbf269e57080d3c8e9d65d3dde6))
* **e2e:** update fixtures for giftcard and discount related functionality ([36cf7e2](https://github.com/Jaal-Yantra-Textiles/v2/commit/36cf7e283bd730d186a8b98922e34d3300116621))
* **e2e:** Update order related fixtures ([6fea661](https://github.com/Jaal-Yantra-Textiles/v2/commit/6fea661567b8685f5c76fc9884d063d7c5a7c4bb))
* Update use of `@medusa/medusa-js` ([#13](https://github.com/Jaal-Yantra-Textiles/v2/issues/13)) ([5ce6b7a](https://github.com/Jaal-Yantra-Textiles/v2/commit/5ce6b7a8210e283bef0f9d9d5ea5d023994da132))
* **google-ads:** upload conversions to Google Ads with per-goal mapping ([9e05428](https://github.com/Jaal-Yantra-Textiles/v2/commit/9e05428f2f9190b10137b6c59c329ad09f4af7cf))
* upload design layer images to S3 instead of storing blob URLs ([9a39116](https://github.com/Jaal-Yantra-Textiles/v2/commit/9a3911648f919edc93e8f2b368f3d8d10b733a1b))
* use route groups ([85fbd32](https://github.com/Jaal-Yantra-Textiles/v2/commit/85fbd327c6ef3e91e27383d2845bbdcd98731032))
* use scoped-categories and scoped-collections endpoints ([b17c174](https://github.com/Jaal-Yantra-Textiles/v2/commit/b17c1743c438b63284da2f816419bda4ed1c5a82))
* v1 ([2c6c55e](https://github.com/Jaal-Yantra-Textiles/v2/commit/2c6c55e03fad86687be5bc9c7180c9175388a414))
* v1 ([21fad1e](https://github.com/Jaal-Yantra-Textiles/v2/commit/21fad1e87228f59df09d505ca81c527aca2db25d))
* variant scoped images ([#527](https://github.com/Jaal-Yantra-Textiles/v2/issues/527)) ([2d10a09](https://github.com/Jaal-Yantra-Textiles/v2/commit/2d10a0992e5a19f59854fadd624403969ba12d5a))
* Various fixes and code improvements ([ef41ddc](https://github.com/Jaal-Yantra-Textiles/v2/commit/ef41ddca38bc3753fd422ad844b5c67186ca55b9))
* **partner-ui:** webstore analytics settings page ([3154907](https://github.com/Jaal-Yantra-Textiles/v2/commit/3154907cb248313b3702603ea64dd5eb57026f38))
* **action:** write github action for running tests on new PR's ([936ef05](https://github.com/Jaal-Yantra-Textiles/v2/commit/936ef0546552476a7f2fcf6c38c3c7a071d8115f))


### Reverts

* Revert "update medusa deps (#94)" (#95) ([a755074](https://github.com/Jaal-Yantra-Textiles/v2/commit/a755074612d526aeb06627a60adc1e786aa64d13)), closes [#94](https://github.com/Jaal-Yantra-Textiles/v2/issues/94) [#95](https://github.com/Jaal-Yantra-Textiles/v2/issues/95)
* Revert "feat: Update use of `@medusa/medusa-js` (#13)" (#14) ([4c90fd2](https://github.com/Jaal-Yantra-Textiles/v2/commit/4c90fd264184948a8e89dc52832842532efd481d)), closes [#13](https://github.com/Jaal-Yantra-Textiles/v2/issues/13) [#14](https://github.com/Jaal-Yantra-Textiles/v2/issues/14)


### BREAKING CHANGES

* **backend:** ("Monorepo Project Structure for New Applications")
applies to fresh scaffolds via create-medusa-app — we adopted the
equivalent layout in Phase 3, so this is now a straight dep bump.

Bumped in apps/backend/package.json:
  @medusajs/admin-sdk          ^2.13.6 -> ^2.14.0
  @medusajs/admin-shared        2.13.6 ->  2.14.0
  @medusajs/cli                 2.13.6 ->  2.14.0
  @medusajs/framework           2.13.6 ->  2.14.0
  @medusajs/icons               2.13.6 ->  2.14.0
  @medusajs/index              ^2.13.6 -> ^2.14.0
  @medusajs/medusa              2.13.6 ->  2.14.0
  @medusajs/medusa-oas-cli     ^2.13.6 -> ^2.14.0
  @medusajs/ui                  4.1.6  ->  4.1.7
  @medusajs/workflows-sdk       2.13.6 ->  2.14.0
  @medusajs/test-utils (devDep) 2.13.6 ->  2.14.0

Verified locally: pnpm install resolves cleanly (peer warnings are
pre-existing and unchanged); pnpm --filter @jyt/backend exec medusa
--version reports CLI 2.14.0, site at apps/backend.

Note: the 2.14.0 reference template ships three new optional packages
(@medusajs/caching, @medusajs/dashboard, @medusajs/draft-order). They
are NOT pulled in here — they are feature additions, not required
upgrades, and can be adopted incrementally if/when needed.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>

# [12.15.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.14.1...v12.15.0) (2026-04-18)


### Features

* **messaging:** add WhatsApp sender selection and persistence per conversation ([ad09acb](https://github.com/Jaal-Yantra-Textiles/v2/commit/ad09acb076879e1cc7d5d2383784f092305f344c))

## [12.14.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.14.0...v12.14.1) (2026-04-17)

# [12.14.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.13.0...v12.14.0) (2026-04-17)


### Features

* **deployment:** add Vercel ignore command support for storefront provisioning ([37fd129](https://github.com/Jaal-Yantra-Textiles/v2/commit/37fd129d5d0c190206a79f6fcf040588b17c008a))

# [12.13.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.12.0...v12.13.0) (2026-04-17)


### Features

* **admin:** add payment submission create flow ([496d982](https://github.com/Jaal-Yantra-Textiles/v2/commit/496d9823339ff11114396eff39eca2ef7c724c4d))

# [12.12.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.11.1...v12.12.0) (2026-04-16)


### Features

* **scripts:** add submodule-aware commit helper ([be4ca72](https://github.com/Jaal-Yantra-Textiles/v2/commit/be4ca720d7a7c60530ff811dac1efb0e21738fc5))

## [12.11.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.11.0...v12.11.1) (2026-04-16)


### Bug Fixes

* **api:** Bunch of storefront related changes ([473ad18](https://github.com/Jaal-Yantra-Textiles/v2/commit/473ad1828048dd7c4f40d9568253c619a9119cad))
* **api:** Fixed certain stuff in the whatsapp business administration ([177ec18](https://github.com/Jaal-Yantra-Textiles/v2/commit/177ec189e487aed0a489a4a02972e390f698aae0))

# [12.11.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.10.0...v12.11.0) (2026-04-15)


### Bug Fixes

* **api:** Energy cost seed and templates added ([85e8b4b](https://github.com/Jaal-Yantra-Textiles/v2/commit/85e8b4b57e00e71ddf3ceabefcdb3fa5f4b09fec))
* **Modules:** Fixed the module resolution ([9ef28aa](https://github.com/Jaal-Yantra-Textiles/v2/commit/9ef28aac6057fe9936dc6408333c1a60ecaee01b))


### Features

* **api:** Fixed the integration test and got the energy cost added ([e0ff81d](https://github.com/Jaal-Yantra-Textiles/v2/commit/e0ff81d76e4ec251a4daaf9766a2f8b6979a538a))

# [12.10.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.9.4...v12.10.0) (2026-04-14)


### Bug Fixes

* **api:** Fixed new api for the whatsapp sycn ([5372907](https://github.com/Jaal-Yantra-Textiles/v2/commit/5372907d2b37256459bc09ce8d9d22400d8e77be))
* **Migration:** fixed the migration and etc ([aae27c8](https://github.com/Jaal-Yantra-Textiles/v2/commit/aae27c8eb48247fd0ba4f28a12bbb88bc9d69354))


### Features

* **api:** We can now intitiate convo on the whatsapp ([90ab538](https://github.com/Jaal-Yantra-Textiles/v2/commit/90ab5383312bc5077fd9ecae90fd9875f7b3949f))

## [12.9.4](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.9.3...v12.9.4) (2026-04-14)


### Bug Fixes

* **admin:** UI fixes ([212cdee](https://github.com/Jaal-Yantra-Textiles/v2/commit/212cdeea383bd1d6ada8343f3a5fdf18a65b3c59))

## [12.9.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.9.2...v12.9.3) (2026-04-13)


### Bug Fixes

* **admin:** UI changes on the messages ([15cb00a](https://github.com/Jaal-Yantra-Textiles/v2/commit/15cb00acb5e9862e636654910252ca9abeee938b))
* **api:** Whats app business verification fixed ([32b2cb7](https://github.com/Jaal-Yantra-Textiles/v2/commit/32b2cb7f276eba218a1abbdb567b5dedf8e93eae))

## [12.9.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.9.1...v12.9.2) (2026-04-13)


### Bug Fixes

* **scripts:** Build script can now check the build on backend ([7d3c219](https://github.com/Jaal-Yantra-Textiles/v2/commit/7d3c219a2da8799a39dd5148e9d736cd4a679304))
* **api:** Fixed the ts errors ([a7ad6b5](https://github.com/Jaal-Yantra-Textiles/v2/commit/a7ad6b50b09ee03842a0adc215f5b933820d11a1))

## [12.9.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.9.0...v12.9.1) (2026-04-13)


### Bug Fixes

* **api:** Fixed whatsapp handler to behave nicel ([96fa7ad](https://github.com/Jaal-Yantra-Textiles/v2/commit/96fa7ad148af13b5d5fe7e92cf416a3ea045904f))

# [12.9.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.8.0...v12.9.0) (2026-04-12)


### Bug Fixes

* **api:** Medusa body parser ([bb62ce5](https://github.com/Jaal-Yantra-Textiles/v2/commit/bb62ce5cb3ad6b797451d1fb3bcf89089e160076))
* **admin:** Whatsapp feature for the external platform ([caaffa2](https://github.com/Jaal-Yantra-Textiles/v2/commit/caaffa28698192064161cf1a9f2420fd48689b8b))


### Features

* **api:** Whatsapp verify feature ([2a05b5f](https://github.com/Jaal-Yantra-Textiles/v2/commit/2a05b5f2b10e18f7bf56c71d3b00eab6c6084992))

# [12.8.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.7.0...v12.8.0) (2026-04-12)


### Bug Fixes

* **workflows:** Workflow type query fix ([4bc650f](https://github.com/Jaal-Yantra-Textiles/v2/commit/4bc650f17978d6e291ad82c0ecaa6fd621f4a7a0))


### Features

* **api:** We made the partner onboarding better ([b4bdbdc](https://github.com/Jaal-Yantra-Textiles/v2/commit/b4bdbdce8e2ae5d8a66bac7d0b76d072d263a6f2))

# [12.7.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.6.0...v12.7.0) (2026-04-11)


### Features

* **api:** Added partner ui and design related API improvments ([0e81055](https://github.com/Jaal-Yantra-Textiles/v2/commit/0e8105554bfbd612499f3e1d69e9116d70f1e933))

# [12.6.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.5.5...v12.6.0) (2026-04-10)


### Bug Fixes

* **api:** Schema and routes ([3eed434](https://github.com/Jaal-Yantra-Textiles/v2/commit/3eed434f628a0e9fc6f68db825afd61e33872312))


### Features

* **api:** Whatsapp standard messaging app ([06fddc9](https://github.com/Jaal-Yantra-Textiles/v2/commit/06fddc9c991973e0e1337c1a261615f71d5f72b9))

## [12.5.5](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.5.4...v12.5.5) (2026-04-10)


### Bug Fixes

* **api:** Ad planning fix ([3ac5557](https://github.com/Jaal-Yantra-Textiles/v2/commit/3ac555715a4d4007d05b3013d89bb148be350bb0))

## [12.5.4](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.5.3...v12.5.4) (2026-04-10)


### Bug Fixes

* **api:** Fixed the ad-planning segmentation ([81be013](https://github.com/Jaal-Yantra-Textiles/v2/commit/81be013529b1203791a4b83cf544d838451753b5))
* **workflows:** Fixed the query.graph of type any ([664a76d](https://github.com/Jaal-Yantra-Textiles/v2/commit/664a76d8baa29afbaaa12f5a965ff4c9adf51b3a))

## [12.5.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.5.2...v12.5.3) (2026-04-08)


### Bug Fixes

* **workflows:** Fixed the any type definition ([2bcba3b](https://github.com/Jaal-Yantra-Textiles/v2/commit/2bcba3b9f66c44e183694009ec35114ce65d486d))
* **api:** Fixed the type issues at the build ([5c0ad03](https://github.com/Jaal-Yantra-Textiles/v2/commit/5c0ad03843d91315a54da052f7147151b49b64d0))
* **api:** i enjoy stability ([a154eb8](https://github.com/Jaal-Yantra-Textiles/v2/commit/a154eb8d1ed61edfed738828147de1552f1e3d21))

## [12.5.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.5.1...v12.5.2) (2026-04-08)


### Bug Fixes

* **api:** Fixe the api and ui adming for the revised designe ([a631ccc](https://github.com/Jaal-Yantra-Textiles/v2/commit/a631cccfbc52108453521de84221206820383304))
* **CI:** Fixed the build issue ([51a1354](https://github.com/Jaal-Yantra-Textiles/v2/commit/51a1354e0cb8c96c2912c5e512cfdeb1fae06deb))

## [12.5.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.5.0...v12.5.1) (2026-04-06)


### Bug Fixes

* **api:** Fixed the command bar ([7dc5e6a](https://github.com/Jaal-Yantra-Textiles/v2/commit/7dc5e6a387abc3e6c7b632386f42bf6f6fd87802))

# [12.5.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.4.4...v12.5.0) (2026-04-06)


### Features

* **api:** Design end to end integration test with cart creation ([84448e2](https://github.com/Jaal-Yantra-Textiles/v2/commit/84448e212d80d8f51def24aebd6b665bc0c68444))

## [12.4.4](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.4.3...v12.4.4) (2026-04-05)


### Bug Fixes

* **workflows:** Fixed the cart order place. ([0203567](https://github.com/Jaal-Yantra-Textiles/v2/commit/020356724a1f6ac8807ca493844a42457f7f66b5))
* **api:** Fixed the require shipping part ([583fbe4](https://github.com/Jaal-Yantra-Textiles/v2/commit/583fbe44201cf245b103af88bce44d078fa4a782))

## [12.4.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.4.2...v12.4.3) (2026-04-03)


### Bug Fixes

* **api:** Change checkout URL to /api/cart/:id/checkout pattern ([e7e040b](https://github.com/Jaal-Yantra-Textiles/v2/commit/e7e040ba867cfeb230e850058d4550db5ee18948))


### Reverts

* Restore /checkout/cart/:id URL pattern ([e16ca7b](https://github.com/Jaal-Yantra-Textiles/v2/commit/e16ca7b02550749df8c901b6142e5e0471f68446))

## [12.4.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.4.1...v12.4.2) (2026-04-03)


### Bug Fixes

* **admin:** Add currency_code to design order detail and use cart currency for pending orders ([abab409](https://github.com/Jaal-Yantra-Textiles/v2/commit/abab40949996632cf61b3bcfd46b767a5f915c81))
* **api:** Fixed the workflow ([e1a5066](https://github.com/Jaal-Yantra-Textiles/v2/commit/e1a5066e51f72c98f5c76c1952500fd96b0ad762))

## [12.4.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.4.0...v12.4.1) (2026-04-03)


### Bug Fixes

* **api:** That's the fix -- 3 small changes: ([355b3fa](https://github.com/Jaal-Yantra-Textiles/v2/commit/355b3faa0f4d724257b9b05e8c53e6c881b5830c))

# [12.4.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.3.1...v12.4.0) (2026-04-01)


### Bug Fixes

* **admin:** Add override_currency support to design order UI ([c965e5a](https://github.com/Jaal-Yantra-Textiles/v2/commit/c965e5ac669250f06d91ed5469df2ffb125ad8e8))
* **api:** Add override_currency to design-order workflow and group design orders by cart ([ab44c9f](https://github.com/Jaal-Yantra-Textiles/v2/commit/ab44c9fd43557a80b7230213f997286192d6abd4))


### Features

* **api:** Add currency_code param to design estimate endpoint ([36d2557](https://github.com/Jaal-Yantra-Textiles/v2/commit/36d25577c1ea4a9fa9e0c254744b634d6793782e))

## [12.3.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.3.0...v12.3.1) (2026-03-30)


### Bug Fixes

* **api:** Sort all runs for the design by created_at DESC (newest first) ([b6670c4](https://github.com/Jaal-Yantra-Textiles/v2/commit/b6670c4a0898352e5c7296f72f95fb0048ade173))
* UI Fix at the partner UI ([2c123a5](https://github.com/Jaal-Yantra-Textiles/v2/commit/2c123a54cf894f73a9e5bc6da3e2c6f1f1aad36b))

# [12.3.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.2.0...v12.3.0) (2026-03-29)


### Bug Fixes

* **api:** Fixed the api to re-run production runs ([db4f3a0](https://github.com/Jaal-Yantra-Textiles/v2/commit/db4f3a041ff5134a066d53835f4f113a2e27bfb8))
* **api:** Fixed the partner and production run API ([6be8464](https://github.com/Jaal-Yantra-Textiles/v2/commit/6be8464ddacf87385de04119ca51098ef1358290))


### Features

* **whatsapp:** Add partner WhatsApp number, deep-link auth, and OTP verification ([702f523](https://github.com/Jaal-Yantra-Textiles/v2/commit/702f5237605ae707c737351aa3480ca2151bff11))
* **whatsapp:** Connect WhatsApp service to SocialPlatform for encrypted DB credentials ([974564c](https://github.com/Jaal-Yantra-Textiles/v2/commit/974564c1c9e387b4c2ca2d0ddd816f4db6b76b1b))

# [12.2.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.1.14...v12.2.0) (2026-03-28)


### Bug Fixes

* **Env Var:** Safely moved ([5842b88](https://github.com/Jaal-Yantra-Textiles/v2/commit/5842b88d6dab522b0ae903f4f87ebf06866f2007))


### Features

* **whatsapp:** Add WhatsApp integration for partner production run notifications ([5912089](https://github.com/Jaal-Yantra-Textiles/v2/commit/59120893798c7394fac958c7b66d5091ba9edc3e))

## [12.1.14](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.1.13...v12.1.14) (2026-03-28)


### Bug Fixes

* **api:** Low /high and priority fixes ([bb8ceee](https://github.com/Jaal-Yantra-Textiles/v2/commit/bb8ceee8b78cffa06cb1b0f789d7e05d71ae21b9))

## [12.1.13](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.1.12...v12.1.13) (2026-03-28)


### Bug Fixes

* **api:** API Changes (complete endpoint) ([a7ac81c](https://github.com/Jaal-Yantra-Textiles/v2/commit/a7ac81ca6feb5f6713ae56c15a8958b73440a062))

## [12.1.12](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.1.11...v12.1.12) (2026-03-28)


### Bug Fixes

* **api:** Complete endpoint now accepts unit_cost per consumption item ([a73156b](https://github.com/Jaal-Yantra-Textiles/v2/commit/a73156b94da0a007deeb6f1e684df078937f7908))

## [12.1.11](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.1.10...v12.1.11) (2026-03-26)


### Bug Fixes

* **api:** Fixed awaiting review ([9e895d1](https://github.com/Jaal-Yantra-Textiles/v2/commit/9e895d131427304ed974072d3febfbd15897e02f))
* **api:** Fixed the production run related details ([52c4b2e](https://github.com/Jaal-Yantra-Textiles/v2/commit/52c4b2e8463f74e52153cb273beb48100d329eae))
* **api:** Fixed the UI and Ux related fixe ([9050732](https://github.com/Jaal-Yantra-Textiles/v2/commit/905073246646f88471b62904fb4351a38d5b5e23))
* **workflows:** Workflow missing the template key ([9c6937c](https://github.com/Jaal-Yantra-Textiles/v2/commit/9c6937ca9de3c86f43c74ec816e7e82220c621ba))

## [12.1.10](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.1.9...v12.1.10) (2026-03-26)


### Bug Fixes

* **docs:** Ficed the bugs ([47b6c26](https://github.com/Jaal-Yantra-Textiles/v2/commit/47b6c260e0b68af80f699823127a58a3fd6093f0))
* **api:** Raw Material unit cost ([1f407ef](https://github.com/Jaal-Yantra-Textiles/v2/commit/1f407ef660b1ca580bc5fbf2c307586d9b52f839))

## [12.1.9](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.1.8...v12.1.9) (2026-03-26)


### Bug Fixes

* **api:** Cancel parent run and individual run ([f2b2da4](https://github.com/Jaal-Yantra-Textiles/v2/commit/f2b2da4fc10f34bf5d4aaf6eb90010f45666c201))
* **api:** Fixed the consumption log at the final ([18f7db9](https://github.com/Jaal-Yantra-Textiles/v2/commit/18f7db971c6bb9dacc9758c3d4a8e62c0507e4ed))
* **api:** Fixed the partner consumption logging ([9d01f01](https://github.com/Jaal-Yantra-Textiles/v2/commit/9d01f01765e2ce2ba7edaef8949736c46aec4bcc))
* **api:** Fixed the production log typescript error ([8734474](https://github.com/Jaal-Yantra-Textiles/v2/commit/87344747982fe862c620508ee4baff17933ad6fe))
* **admin:** Fixed the production run related API and UI ([1990cc9](https://github.com/Jaal-Yantra-Textiles/v2/commit/1990cc9be767e575a71baa5394b1faefb3fb3fa7))

## [12.1.8](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.1.7...v12.1.8) (2026-03-25)


### Bug Fixes

* **api:** Fixed the cancel guard ([f2147b7](https://github.com/Jaal-Yantra-Textiles/v2/commit/f2147b7ee88373859c066bcb69743b8cd121cf2a))
* **api:** Fixed the partner send to design stuff ([c0dcaa3](https://github.com/Jaal-Yantra-Textiles/v2/commit/c0dcaa3066b0d44bde9dfbd2bf9fd89d9ec29bf3))
* **api:** Fixed the UI and prod run cancel workflow ([e891064](https://github.com/Jaal-Yantra-Textiles/v2/commit/e89106418e29e2e323f4a0e498b5e33a13476b31))

## [12.1.7](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.1.6...v12.1.7) (2026-03-25)


### Bug Fixes

* Fix 1: Manage Locations — partner-scoped stock locations ([fedae4e](https://github.com/Jaal-Yantra-Textiles/v2/commit/fedae4ee265c3565ce0b88b2a30465f62c331f8f))
* **api:** Fixed reservation api related , products variant and etc ([02d4842](https://github.com/Jaal-Yantra-Textiles/v2/commit/02d4842a64e9c158f80bce81a9c5af28b9c258ab))
* **api:** New: Partner-scoped Reservations API ([ff6af03](https://github.com/Jaal-Yantra-Textiles/v2/commit/ff6af032b21e96401fb8e86e971f73ab32131af0))

## [12.1.6](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.1.5...v12.1.6) (2026-03-25)


### Bug Fixes

* **api:** Currency Conversion ([2c0a3fa](https://github.com/Jaal-Yantra-Textiles/v2/commit/2c0a3fa8856f01500da9f6284296e9deda72852a))
* **admin:** Fixed the partner to show the send or not send ([47ffa36](https://github.com/Jaal-Yantra-Textiles/v2/commit/47ffa36ccd81748a11b841dd539517b07104753e))
* **api:** Fixed the prodution sectoin in the partner ui ([d6408a1](https://github.com/Jaal-Yantra-Textiles/v2/commit/d6408a1395d8a1e6ca4b126c229d6013e48eca8c))

## [12.1.5](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.1.4...v12.1.5) (2026-03-24)


### Bug Fixes

* **api:** Ad PLanning some API were missing ([4a7b0ff](https://github.com/Jaal-Yantra-Textiles/v2/commit/4a7b0ff0928102c67666ee7558a2020ca4e4257d))

## [12.1.4](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.1.3...v12.1.4) (2026-03-24)


### Bug Fixes

* **api:** Fixed the customer updates ([4071fb8](https://github.com/Jaal-Yantra-Textiles/v2/commit/4071fb8e056188fbe3151e3f10b9000f874aa8f4))
* **workflows:** Fixed the when guards ([512d041](https://github.com/Jaal-Yantra-Textiles/v2/commit/512d041441463fb511e77039c6c7197a1b85449a))

## [12.1.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.1.2...v12.1.3) (2026-03-24)


### Bug Fixes

* **docs:** Entering bug fixes ([95189ab](https://github.com/Jaal-Yantra-Textiles/v2/commit/95189ab25700ede1b3b6aa8acf04dac218f30830))
* **api:** Fixed the production runs ([f89ae6b](https://github.com/Jaal-Yantra-Textiles/v2/commit/f89ae6babcf2b3aaa0064f967de4a50a6f113e58))

## [12.1.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.1.1...v12.1.2) (2026-03-24)


### Bug Fixes

* **workflows:** Fixed the maileroo ([ba066a8](https://github.com/Jaal-Yantra-Textiles/v2/commit/ba066a86c0343e2c6273ce0a1d5db508b7c47120))

## [12.1.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.1.0...v12.1.1) (2026-03-23)


### Bug Fixes

* **admin:** Fixed the email templating issue ([0002d72](https://github.com/Jaal-Yantra-Textiles/v2/commit/0002d72d918549c324639e9a9598a69d7d144676))

# [12.1.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v12.0.0...v12.1.0) (2026-03-23)


### Features

* **admin:** Adding the category dropdown values ([452abef](https://github.com/Jaal-Yantra-Textiles/v2/commit/452abef8e1e9bc9c0b7141b177f27d78af270130))

# [12.0.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v11.1.0...v12.0.0) (2026-03-23)


### Bug Fixes

* **admin:** Adding more fields at the design printing stuff ([e16294c](https://github.com/Jaal-Yantra-Textiles/v2/commit/e16294cf74a447770f0e2324cc752b49aff27b3d))
* **admin:** Images were getting cut across page breaks because: ([c3bc29d](https://github.com/Jaal-Yantra-Textiles/v2/commit/c3bc29d92da715dc26d73fbbb9ffa4ec650f7147))
* **admin:** Moodboard raster images ([2412327](https://github.com/Jaal-Yantra-Textiles/v2/commit/2412327ba11513500c4d3da02e964ffd3ee5c0ca))


### Features

* **api:** Fixed the build issues ([fe5837a](https://github.com/Jaal-Yantra-Textiles/v2/commit/fe5837af22a80200528e5d88bd6967cb09f4e673))
* **api:** Inventory Import using data grid ([db92a6f](https://github.com/Jaal-Yantra-Textiles/v2/commit/db92a6f0ac1a12806923ead718e8f39272bf1959))


### BREAKING CHANGES

* **api:**

# [11.1.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v11.0.0...v11.1.0) (2026-03-22)


### Bug Fixes

* **admin:** Fixed the issue for the data table ([0a63e9e](https://github.com/Jaal-Yantra-Textiles/v2/commit/0a63e9ec51f4fcd65ad42efdbb6609dc41c4d712))
* **workflows:** Fixed the mailjet settings ([fb84953](https://github.com/Jaal-Yantra-Textiles/v2/commit/fb84953e585f3b81bf98cb84b84a5f2417f7ab84))


### Features

* **api:** Built designs logs for the samples ([309a1ac](https://github.com/Jaal-Yantra-Textiles/v2/commit/309a1ac19b725045875861b7c52ff4d13bb647e4))
* **admin:** UI features to send partner in batches ([69437a3](https://github.com/Jaal-Yantra-Textiles/v2/commit/69437a3a628edb8aecf2bb266c84c8635a8e593f))

# [11.0.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.18.1...v11.0.0) (2026-03-22)


### Bug Fixes

* **api:** Fixed the graph catch all api issue ([e779fbc](https://github.com/Jaal-Yantra-Textiles/v2/commit/e779fbc8a98cb09d1a0d4a73293d5c6d863867fc))
* **admin:** Fixed the url path for image loading the Moodboard ([6e1c24d](https://github.com/Jaal-Yantra-Textiles/v2/commit/6e1c24de4d0d4dd8550f314e3ee38aa308e8fd6e))
* **admin:** refreshCanvasImages now: ([5c4f611](https://github.com/Jaal-Yantra-Textiles/v2/commit/5c4f6117f3f9d11fec0875ba178c72045529a3fd))


### BREAKING CHANGES

* **admin:**

## [10.18.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.18.0...v10.18.1) (2026-03-22)


### Bug Fixes

* **api:** Fixed image loading ([bb00ba7](https://github.com/Jaal-Yantra-Textiles/v2/commit/bb00ba7a4a7756edbd621b5ec794eeacd0073ef4))
* **admin:** Fixed it to handle the existing image ([3bfed8a](https://github.com/Jaal-Yantra-Textiles/v2/commit/3bfed8aae44234e5351a96a797514d0bd0a41320))
* **admin:** Fixed the excalidraw ([a0f0add](https://github.com/Jaal-Yantra-Textiles/v2/commit/a0f0addb4d230cfcecc3b5f958c7c365c5f0605a))

# [10.18.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.17.3...v10.18.0) (2026-03-22)


### Bug Fixes

* **admin:** Custom design preview ([d7f824c](https://github.com/Jaal-Yantra-Textiles/v2/commit/d7f824ce631925c625d484a71becc0c418e54861))
* **admin:** Fixed the poreview route ([ad6e389](https://github.com/Jaal-Yantra-Textiles/v2/commit/ad6e389279620df731231b9b90577a78bfad65dc))
* **api:** Fixed the printing ([790112e](https://github.com/Jaal-Yantra-Textiles/v2/commit/790112ecd9faeefb9d9d763def235ffb74a99cb5))


### Features

* **api:** moodboard sending cutout ([14b2577](https://github.com/Jaal-Yantra-Textiles/v2/commit/14b25773bdec6ed7356b87e492af518858097d6f))

## [10.17.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.17.2...v10.17.3) (2026-03-22)


### Bug Fixes

* **workflows:** blog-key set ([412bac4](https://github.com/Jaal-Yantra-Textiles/v2/commit/412bac4365600ea2f7fc18033e9fe0584ecac210))
* **workflows:** Build passed clean. All three TS errors fixed: ([833ae0b](https://github.com/Jaal-Yantra-Textiles/v2/commit/833ae0bfc683b97ce29a916f14f8ec2a220569f6))
* **workflows:** Fixed the template processing ([7789eb4](https://github.com/Jaal-Yantra-Textiles/v2/commit/7789eb44842f4d87f92692eb6d6f145259e1bd60))

## [10.17.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.17.1...v10.17.2) (2026-03-21)


### Bug Fixes

* **api:** Fixed code workflow error ([addf9c0](https://github.com/Jaal-Yantra-Textiles/v2/commit/addf9c01ac36ddcee10a39501dddfe1a47a4a79c))
* **api:** Fixed mailjet and distribution load ([5f371f4](https://github.com/Jaal-Yantra-Textiles/v2/commit/5f371f42c3bf0efbd0e89e9d49129a9c8f35eeeb))
* **api:** Fixed the payment providers and return and refunds ([d11c797](https://github.com/Jaal-Yantra-Textiles/v2/commit/d11c79700b335a20a578e64376403aa6c7e2981b))
* **api:** Fixed the regin, providers ([3dfeca0](https://github.com/Jaal-Yantra-Textiles/v2/commit/3dfeca0fbee28d6fb902cdb76b83580219ac9836))
* **api:** Fixed the return reason link service ([d361b2c](https://github.com/Jaal-Yantra-Textiles/v2/commit/d361b2cb5f34673eb6eb53967bde2867369a4abb))
* **api:** Partners can now add subsc and delete them ([fd35d76](https://github.com/Jaal-Yantra-Textiles/v2/commit/fd35d76a4e290ae487ee726c368df1fab686fa5b))
* **api:** Payment provider to config ([01a6488](https://github.com/Jaal-Yantra-Textiles/v2/commit/01a648875aa04644c4068b56d4383a717289b20e))

## [10.17.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.17.0...v10.17.1) (2026-03-21)


### Bug Fixes

* **workflows:** 500 errors are gone ([103197d](https://github.com/Jaal-Yantra-Textiles/v2/commit/103197d2a972b9b13df8addcd9fae69708d9ca66))
* **api:** Fixed the metadata to use the theme data ([182ac12](https://github.com/Jaal-Yantra-Textiles/v2/commit/182ac1254957b3f707077c122e5b6c98e80faea8))
* **Api:** Fixed the partner Update ([7111e73](https://github.com/Jaal-Yantra-Textiles/v2/commit/7111e733f3d12d50fdd9ac3ae3c1cc065e49981c))

# [10.17.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.16.0...v10.17.0) (2026-03-21)


### Bug Fixes

* **api:** Animation editor fix ([d8acdaf](https://github.com/Jaal-Yantra-Textiles/v2/commit/d8acdafbae1e5304067e23e7fb501f18aaabeae3))


### Features

* **api:** Product Design Page Matches the layout ([0df86e9](https://github.com/Jaal-Yantra-Textiles/v2/commit/0df86e98c3c1e3b1b077df461d63a27324fc4f6b))

# [10.16.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.15.0...v10.16.0) (2026-03-21)


### Features

* **api:** Admin can now send designs ([7b508a2](https://github.com/Jaal-Yantra-Textiles/v2/commit/7b508a2c813bc9fcccec4b60204cdf36a1908f17))

# [10.15.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.14.2...v10.15.0) (2026-03-20)


### Features

* **api:** A new way to create the order ([8e0fc81](https://github.com/Jaal-Yantra-Textiles/v2/commit/8e0fc81bff9c0cf6621f33cf2162c3ea1e5c750e))

## [10.14.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.14.1...v10.14.2) (2026-03-20)


### Bug Fixes

* **api:** Fixed a lot of bugs, including the Shipping Creation using delhivery ([8036f8e](https://github.com/Jaal-Yantra-Textiles/v2/commit/8036f8e1f3e586e2baba335d13886ce650179f44))

## [10.14.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.14.0...v10.14.1) (2026-03-20)


### Bug Fixes

* **api:** Fixed some ui related issues ([19e76da](https://github.com/Jaal-Yantra-Textiles/v2/commit/19e76da9dc5cca2b6cd092939d7807e1e175882a))
* **Partner UI:** Z-index at the discover product pages ([452741b](https://github.com/Jaal-Yantra-Textiles/v2/commit/452741b37b16319333f35a8343761ed6427742c9))

# [10.14.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.13.0...v10.14.0) (2026-03-20)


### Features

* **Partner:** Now you can edit the entire website ([dde594a](https://github.com/Jaal-Yantra-Textiles/v2/commit/dde594a00e314cb9ca639e74154426b1da522924))

# [10.13.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.12.3...v10.13.0) (2026-03-20)


### Bug Fixes

* **api:** 1. fulfillmentService.listFulfillmentOptions is not a function ([3a6bcab](https://github.com/Jaal-Yantra-Textiles/v2/commit/3a6bcaba499f483a219f4248020323e5475d4407))
* **Root cause of the 400: The postal codes being passed aren't valid 6-digit Indian pincodes. Delhivery is India-only — if a storefront checkout has a US zip code like 10001 (5 digits) or a UK postcode like SW1A:** 1AA, the API rejects it with 400. ([6a74863](https://github.com/Jaal-Yantra-Textiles/v2/commit/6a74863a8a54e02add58e6afafc84adf9c2b514f))
* **api:** A lot of stuff on the train ([15a213d](https://github.com/Jaal-Yantra-Textiles/v2/commit/15a213d86e03eab206baa253d0d76ecbfc68d5d0))
* add .gitmodules for storefront-starter submodule ([c118c7b](https://github.com/Jaal-Yantra-Textiles/v2/commit/c118c7be05453143fa69a7a655a71808d7fc0c94))
* **api:** Build fix ([ee4fdfa](https://github.com/Jaal-Yantra-Textiles/v2/commit/ee4fdfa16d619329795131da3ae6cf414a9d6a7a))
* **api:** category fix ([869897c](https://github.com/Jaal-Yantra-Textiles/v2/commit/869897c7015b3c550ca1680f317ea8cc7c1a9138))
* **api:** Changing the partners api ([7f98ffd](https://github.com/Jaal-Yantra-Textiles/v2/commit/7f98ffd76abb8879c15b03bbe598de8b5062f538))
* **api:** Fix — auto-derives S3 config from existing backend env vars and passes to Vercel: ([c200b37](https://github.com/Jaal-Yantra-Textiles/v2/commit/c200b37880bed0f8e4517180334b289484b3028b))
* **workflows:** Fix: 5 Delhivery options → 1 ([083bad1](https://github.com/Jaal-Yantra-Textiles/v2/commit/083bad18ac6363ffc1d362892f9e3b3970d1e6fa))
* **api:** Fixed a lot of bugs ([62cf975](https://github.com/Jaal-Yantra-Textiles/v2/commit/62cf975e78776adcb08758b1c5ff725f98fbfc0e))
* **admin:** Fixed admin and store distinction ([824d6f6](https://github.com/Jaal-Yantra-Textiles/v2/commit/824d6f67f4bcb4b98b0aea182dbd494874310120))
* **api:** Fixed id typescirpt ([f512b5c](https://github.com/Jaal-Yantra-Textiles/v2/commit/f512b5cebe54d96ad07c654f0a42d1fede01eb06))
* **api:** Fixed many bugs ([a1e89fa](https://github.com/Jaal-Yantra-Textiles/v2/commit/a1e89fabbcf2876916ed58540a2533985a5da3ad))
* **partnerui:** Fixed many things like production runs and etc ([b185d41](https://github.com/Jaal-Yantra-Textiles/v2/commit/b185d4124395e1ea178cb2263783da0785868410))
* **api:** Fixed many things ([1055c5b](https://github.com/Jaal-Yantra-Textiles/v2/commit/1055c5b102b7236c3b73b4184850e068cd5b439d))
* **api:** Fixed the decimal value system ([9376d7b](https://github.com/Jaal-Yantra-Textiles/v2/commit/9376d7b2cf64b87e950c516fb54310f2e31936c3))
* **api:** Fixed the issue inside the delhivery data delivery ([470bb0a](https://github.com/Jaal-Yantra-Textiles/v2/commit/470bb0a4003e5f3b5ef7a9633569697f431b1ea7))
* **api:** Fixed the module config ([e33769d](https://github.com/Jaal-Yantra-Textiles/v2/commit/e33769d844380955b2ae7cf37af7feb0abeb0704))
* **api:** Fixed the object deletion ([55645c0](https://github.com/Jaal-Yantra-Textiles/v2/commit/55645c06bc3b901556366958ee449480d4c7e8c2))
* **workflows:** Fixed the transform ([1196886](https://github.com/Jaal-Yantra-Textiles/v2/commit/11968866dd09b3f9e8a837b1da18f747bdaa2666))
* **api:** listPageWorkflow was not filtering by website_id ([2532a10](https://github.com/Jaal-Yantra-Textiles/v2/commit/2532a102139d57d47a60c59d408cb7915afe9d2a))
* **api:** Loggin the current admin ([d5f4859](https://github.com/Jaal-Yantra-Textiles/v2/commit/d5f4859be1ba455928ecca4ed7ad8850d5e229a5))
* **api:** make website_id required in listPageWorkflow, always filter by it ([d4b4975](https://github.com/Jaal-Yantra-Textiles/v2/commit/d4b4975c699c16896a742a8bab91c2f8d9478ff8))
* **workflows:** Now revert the step back to the cleaner signature and use transform in the workflow. ([e78cda4](https://github.com/Jaal-Yantra-Textiles/v2/commit/e78cda4837db0be4106f00faf45ce1422b354f0a))
* **api:** Partner API matching ([fe7150e](https://github.com/Jaal-Yantra-Textiles/v2/commit/fe7150e1643781f7871bcb949b171b566c829bcc))
* **workflows:** Partner fulfilment setting ([b39249c](https://github.com/Jaal-Yantra-Textiles/v2/commit/b39249c54f28220d05b039b52111edb98988dfc5))
* **api:** Partner level inventory scoping ([032e8ef](https://github.com/Jaal-Yantra-Textiles/v2/commit/032e8ef176ba31bb8c1aada68a4e1a0541dd6213))
* **tests:** Partner scoped tests ([dc920df](https://github.com/Jaal-Yantra-Textiles/v2/commit/dc920df89e12ab49a9b2594a4703ac13a1819381))
* **tests:** Partner tests ([270c0dc](https://github.com/Jaal-Yantra-Textiles/v2/commit/270c0dcf197e7b81da54488ba439faaea9def636))
* **api:** Partner UI fixes ([5ab964b](https://github.com/Jaal-Yantra-Textiles/v2/commit/5ab964b2dff11cb9ef391bd2fd271058d549e280))
* **scripts:** Partner UI ([87a744b](https://github.com/Jaal-Yantra-Textiles/v2/commit/87a744bb2cb75826d5d0225d146d1ffc5acc7090))
* **api:** Partner workflows replaced ([bad03c0](https://github.com/Jaal-Yantra-Textiles/v2/commit/bad03c08bcdcb6fb892466e10377dd1fa2c2d505))
* **api:** production runs showing wrong data ([64fecb8](https://github.com/Jaal-Yantra-Textiles/v2/commit/64fecb818e85140dd7242edef3435155ab58fbfe))
* Progress Type script error ([265214e](https://github.com/Jaal-Yantra-Textiles/v2/commit/265214e60c332ea416e617f0a7d6fbd6d919218e))
* **partner-ui:** proper content flow — store check, storefront check, create pages ([954569e](https://github.com/Jaal-Yantra-Textiles/v2/commit/954569e78fd537fae44bb3e897b9b70b3bcf2ec7))
* **partner-ui:** replace SingleColumnPage with div in content list ([c6053e2](https://github.com/Jaal-Yantra-Textiles/v2/commit/c6053e2d2821262a5ceabc062353086607ae9838))
* **api:** revert workflow change, pass website_id in partner route filters ([d9497b9](https://github.com/Jaal-Yantra-Textiles/v2/commit/d9497b9f096b88a22f85298c84d6d18c3608544d))
* **Partner:** Root cause: The design detail page was reading from wrong data paths: ([6c66745](https://github.com/Jaal-Yantra-Textiles/v2/commit/6c6674598a046b2dd50bbc20f4223efdd3d8a9e7))
* **api:** Route Focus Moda and other Api fix ([3b36d8e](https://github.com/Jaal-Yantra-Textiles/v2/commit/3b36d8eff980b52cb423df6dee08702bff7ad15b))
* **api:** Sub Domain Fix ([8303a69](https://github.com/Jaal-Yantra-Textiles/v2/commit/8303a6922fd65df2039133d436dfd4804978a4bc))
* TypeScript issues in partner website route and admin pages route ([d2924b7](https://github.com/Jaal-Yantra-Textiles/v2/commit/d2924b7161e4407f8435b649dfc075237cd72ec3))
* **partner-ui:** use DataTable pattern for content list matching other routes ([380389d](https://github.com/Jaal-Yantra-Textiles/v2/commit/380389dad7e75590ee3eade0536f2325220fa589))
* **api:** use retrieveFulfillmentOptions instead of non-existent listFulfillmentOptions ([188197b](https://github.com/Jaal-Yantra-Textiles/v2/commit/188197b33bd3df634f13e219e0f660fb53dd6710))
* **api:** use website_id in partner metadata for direct website lookup ([ec82bc1](https://github.com/Jaal-Yantra-Textiles/v2/commit/ec82bc18830bee0a61931f0b007ca26dd00f3a98))
* **workflows:** Verfication work ([7c8bf28](https://github.com/Jaal-Yantra-Textiles/v2/commit/7c8bf28843ffc60a2d6fa17c8423788c5a2d7411))
* **api:** Website .id ([cf025d8](https://github.com/Jaal-Yantra-Textiles/v2/commit/cf025d870680ba2217df5f3b1a8025c473f1f6cc))


### Features

* **api:** Added Discovery of the Product ([e6d961d](https://github.com/Jaal-Yantra-Textiles/v2/commit/e6d961d4b52abf532c38b29752a6c6f0d55fe42a))
* **api:** Admin creation support for the partners ([6f34555](https://github.com/Jaal-Yantra-Textiles/v2/commit/6f34555ecadca6faac85d2b318c8d20a689f0381))
* **api:** Auto-setup on store creation: ([78fc4f3](https://github.com/Jaal-Yantra-Textiles/v2/commit/78fc4f3666bbacf3f5efed21d0c1b309cea166d6))
* **api:** Backend (GET /store/partner-showcase): ([3304a18](https://github.com/Jaal-Yantra-Textiles/v2/commit/3304a18ed50b39f7e4d04e17880b5b2971c8301f))
* **partner:** move storefront details from metadata to table columns ([91e8acb](https://github.com/Jaal-Yantra-Textiles/v2/commit/91e8acb1dad5e4718e2d8905ccc0ef961d73e53e))
* **partner-ui:** move storefront editor to Partner UI as "Content" section ([4f79875](https://github.com/Jaal-Yantra-Textiles/v2/commit/4f798755520088834a0ede7d9014f0a407ed8cea))
* **api:** Partner can now create settings.theme ([9fd3727](https://github.com/Jaal-Yantra-Textiles/v2/commit/9fd3727079a86a34e2e290657d3c124e4a544889))
* **storefront:** partner storefront editor with visual page builder and live preview ([7ac9a10](https://github.com/Jaal-Yantra-Textiles/v2/commit/7ac9a1088dd05596c3acd1e8bea7939d865a4c8c))
* **workflows:** Payment provider payu is now supported ([0513e4a](https://github.com/Jaal-Yantra-Textiles/v2/commit/0513e4ab754e9f7e178c0dd53970f79147d14efe))
* **workflows:** Razorpay ([1b25bbc](https://github.com/Jaal-Yantra-Textiles/v2/commit/1b25bbc04976e4d53d11b50b47e890973ba66f31))
* **UI:** Skeleton Loading ([c0d637d](https://github.com/Jaal-Yantra-Textiles/v2/commit/c0d637d74868080e1f7e382b1a4e48adf9361640))
* **api:** Store channel scoping ([f40fd65](https://github.com/Jaal-Yantra-Textiles/v2/commit/f40fd65ad292b89d65f971fd1c78d9fc46fac3ac))
* theme editor in RouteFocusModal + fix storefront cache ([27536c3](https://github.com/Jaal-Yantra-Textiles/v2/commit/27536c39aa8201b5323bf362c8112530fde640cd))
* **partner-ui:** use RouteFocusModal for page editor overlay ([b39cf84](https://github.com/Jaal-Yantra-Textiles/v2/commit/b39cf842cf0b32564cb78a99605848c908f1c74e))
* **api:** Vercel domain ad ([4f48840](https://github.com/Jaal-Yantra-Textiles/v2/commit/4f48840e6cfaba3400c8fc1007378395571f1a1d))

## [10.12.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.12.2...v10.12.3) (2026-03-14)


### Bug Fixes

* **api:** Partner UI ([41234de](https://github.com/Jaal-Yantra-Textiles/v2/commit/41234de277d80d3ca00ba330ff75820b4b889e59))

## [10.12.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.12.1...v10.12.2) (2026-03-14)


### Bug Fixes

* **api:** Fixed the partner ui ([369b197](https://github.com/Jaal-Yantra-Textiles/v2/commit/369b197db1176be51a25327452f879fd053788df))

## [10.12.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.12.0...v10.12.1) (2026-03-14)


### Bug Fixes

* **api:** Fixes on the store front ([015cfca](https://github.com/Jaal-Yantra-Textiles/v2/commit/015cfcae805a649f9ccb97a1f5c841c3421f61be))
* **api:** Partner Service Worked out ([dd5e11e](https://github.com/Jaal-Yantra-Textiles/v2/commit/dd5e11e65cc43981be6e1ab2dde077c2dd45fd19))
* **api:** Partners ([3613db9](https://github.com/Jaal-Yantra-Textiles/v2/commit/3613db9767808c2e65581b3773b2c616d96808d3))
* **Partner UU:** The partner UI was manually creating FormData and calling sdk.client.fetch ([9f6255e](https://github.com/Jaal-Yantra-Textiles/v2/commit/9f6255e408eb1ab57901270ccad8ff13c065848d))

# [10.12.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.11.0...v10.12.0) (2026-03-14)


### Features

* **api:** Partners now scoped the customer ([d1848a7](https://github.com/Jaal-Yantra-Textiles/v2/commit/d1848a763f8d4ec4bfa6c409aff15c0ce6859ddb))

# [10.11.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.10.0...v10.11.0) (2026-03-14)


### Features

* **api:** store routes scope categories & collections via publishable key ([7ae85f9](https://github.com/Jaal-Yantra-Textiles/v2/commit/7ae85f933fc0631df75beb61c625b5d2941c9f20))

# [10.10.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.9.0...v10.10.0) (2026-03-14)


### Features

* **api:** Partner-scoped categories & collections via store links ([4b1bd81](https://github.com/Jaal-Yantra-Textiles/v2/commit/4b1bd8115a293f32d72ea87796d33e01c7217ea4))

# [10.9.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.8.3...v10.9.0) (2026-03-14)


### Bug Fixes

* **api:** Fixed the workflow type issues ([42658aa](https://github.com/Jaal-Yantra-Textiles/v2/commit/42658aa6312b742f14e1de7095b18326b8cc360f))
* **Vercel:** fixing the project name ([4adc722](https://github.com/Jaal-Yantra-Textiles/v2/commit/4adc7220cf7f89c431fdbb90ef15ab8dbef3532c))
* **Product:** Partners can now create a website at whim ([0910534](https://github.com/Jaal-Yantra-Textiles/v2/commit/09105343189b563c43e23aa18ce7f8490002b773))


### Features

* **api:** Partners now can create full fledged store ([73e721e](https://github.com/Jaal-Yantra-Textiles/v2/commit/73e721e196acbbfa468b8787f61d6072dc50034f))
* **api:** Partners now provision stores ([91770f1](https://github.com/Jaal-Yantra-Textiles/v2/commit/91770f164490e9ce31940046d2cd26d69b3122b8))

## [10.8.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.8.2...v10.8.3) (2026-03-13)


### Bug Fixes

* **Partners:** Fixed partner filters ([8877226](https://github.com/Jaal-Yantra-Textiles/v2/commit/8877226357d927e873724113746db3d8e5adaeba))

## [10.8.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.8.1...v10.8.2) (2026-03-13)


### Bug Fixes

* **workflows:** Dismiss all remote links before deleting a design ([8dc8aa5](https://github.com/Jaal-Yantra-Textiles/v2/commit/8dc8aa5d9a8351b3d8e57204383e60ef7f1f431a))
* **links:** Remove dead agreement links and restore feedback indexing ([9b046c9](https://github.com/Jaal-Yantra-Textiles/v2/commit/9b046c9a8c9037c93e9a9266ebcd68e16e09c94f))

## [10.8.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.8.0...v10.8.1) (2026-03-13)


### Bug Fixes

* **api:** Module links causing stress ([114e491](https://github.com/Jaal-Yantra-Textiles/v2/commit/114e4913e35c8ddb6f633d8c68469dc31aaea74b))

# [10.8.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.7.0...v10.8.0) (2026-03-13)


### Bug Fixes

* Node ENV setting unset ([7473b88](https://github.com/Jaal-Yantra-Textiles/v2/commit/7473b881fb3e3f88bfdf2ef1362d01cceab0be54))


### Features

* **api:** Store admin api inside the partner ([64e4e0a](https://github.com/Jaal-Yantra-Textiles/v2/commit/64e4e0ae03c3e96e194b7932ba1b400abfc312d2))

# [10.7.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.6.1...v10.7.0) (2026-03-13)


### Features

* **api:** Added a verification thing on the form for people to first verfiy and then send data ([8d22267](https://github.com/Jaal-Yantra-Textiles/v2/commit/8d22267cd1301ac966f9715c12b2ed78bdbb4645))

## [10.6.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.6.0...v10.6.1) (2026-03-13)


### Bug Fixes

* **api:** Fixed agreements related bugs ([37da9ce](https://github.com/Jaal-Yantra-Textiles/v2/commit/37da9cedfef4fd3a569fe8fbde5c14f044e810cd))
* **admin:** Fixed to use date picker and usePrompt ([00ead6c](https://github.com/Jaal-Yantra-Textiles/v2/commit/00ead6c310bb157099b58ed01bbbf33291124bff))

# [10.6.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.5.0...v10.6.0) (2026-03-12)


### Features

* **api:** design lifecycle ([b33f728](https://github.com/Jaal-Yantra-Textiles/v2/commit/b33f728def0de567ec53e0f2ff14e4f54e8db4d1))

# [10.5.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.4.1...v10.5.0) (2026-03-12)


### Bug Fixes

* **admin:** Fixed the @ direction ([21c78bb](https://github.com/Jaal-Yantra-Textiles/v2/commit/21c78bbe509235d0c5681e1b0b5514252985a499))


### Features

* **api:** Admin-User-Design Full Flow ([adefa3e](https://github.com/Jaal-Yantra-Textiles/v2/commit/adefa3e17cb7d7dacad61c6fe843ed7a4536a776))

## [10.4.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.4.0...v10.4.1) (2026-03-12)


### Bug Fixes

* **admin:** Fixed the layout of the reports ([08c40d1](https://github.com/Jaal-Yantra-Textiles/v2/commit/08c40d123a7935ec5d48653b7faea32cbb3942b4))

# [10.4.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.3.0...v10.4.0) (2026-03-11)


### Features

* **api:** Payment reporting system ([707e05f](https://github.com/Jaal-Yantra-Textiles/v2/commit/707e05fd9c2154a7c152faa29ad721d2fcf7e0a3))

# [10.3.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.2.3...v10.3.0) (2026-03-11)


### Features

* **api:** Price estimation API ([16e377e](https://github.com/Jaal-Yantra-Textiles/v2/commit/16e377eb2ec5f8fc56b3c02818e43db8dd4f926e))

## [10.2.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.2.2...v10.2.3) (2026-03-10)


### Bug Fixes

* **admin:** Design Component fix ([6123e68](https://github.com/Jaal-Yantra-Textiles/v2/commit/6123e68b8890ddebb03cf6b42abeee6cbb83a988))

## [10.2.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.2.1...v10.2.2) (2026-03-10)


### Bug Fixes

* **admin:** Fixed the design layout for the Meta Ads Tab ([e1419e1](https://github.com/Jaal-Yantra-Textiles/v2/commit/e1419e1ec025c16e976e99cc535340e6e0b94fc2))

## [10.2.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.2.0...v10.2.1) (2026-03-10)


### Bug Fixes

* **api:** design now be bundled ([9381583](https://github.com/Jaal-Yantra-Textiles/v2/commit/9381583d82013c0ac4b896ede4c2fa3fc9e2a2e6))

# [10.2.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.1.5...v10.2.0) (2026-03-10)


### Features

* **admin:** Changes in the meta ads ([fa79360](https://github.com/Jaal-Yantra-Textiles/v2/commit/fa793608bf4a932baf5bd7ca2f88c21c7b0c03b6))

## [10.1.5](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.1.4...v10.1.5) (2026-03-10)


### Bug Fixes

* **admin:** Fixing the send loading on the command bar ([892aaf7](https://github.com/Jaal-Yantra-Textiles/v2/commit/892aaf710bebd3eef62111d913b2b36618c042a2))
* **api:** Partner being sent ([0f30178](https://github.com/Jaal-Yantra-Textiles/v2/commit/0f3017826b65d486ba81b8fb76d440bc77c59410))

## [10.1.4](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.1.3...v10.1.4) (2026-03-09)


### Bug Fixes

* **admin:** Media listing from the design ([055dd56](https://github.com/Jaal-Yantra-Textiles/v2/commit/055dd56ef146767842ebfaf85011c16dd55112e2))

## [10.1.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.1.2...v10.1.3) (2026-03-09)


### Bug Fixes

* **admin:** QR GEN ([b637e36](https://github.com/Jaal-Yantra-Textiles/v2/commit/b637e36edd8bada017cc48d8f5a1650488b93e39))

## [10.1.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.1.1...v10.1.2) (2026-03-09)


### Bug Fixes

* **admin:** QR fixer ([7a36d05](https://github.com/Jaal-Yantra-Textiles/v2/commit/7a36d05be1872a3e86e65bf938aaa7cebf2cd37c))
* **api:** Search for designs ([8484a5f](https://github.com/Jaal-Yantra-Textiles/v2/commit/8484a5f5d82c12a39a4e24c15648865af44b050d))

## [10.1.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.1.0...v10.1.1) (2026-03-09)


### Bug Fixes

* **Index:** removing it for now ([4fdfd69](https://github.com/Jaal-Yantra-Textiles/v2/commit/4fdfd6992e481cedc737beebcfe392020a01575b))

# [10.1.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.0.1...v10.1.0) (2026-03-09)


### Features

* **admin:** Currency default converter ([aa822b6](https://github.com/Jaal-Yantra-Textiles/v2/commit/aa822b6b65d9ace36bc4287059c86b0b02a9f07c))

## [10.0.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v10.0.0...v10.0.1) (2026-03-09)


### Bug Fixes

* **admin:** Fixed the admin layouts ([5d5e128](https://github.com/Jaal-Yantra-Textiles/v2/commit/5d5e128f0147845739adbb7ea6f0da3a0d0b72b5))
* **admin:** Qr code fixer ([0f02d1d](https://github.com/Jaal-Yantra-Textiles/v2/commit/0f02d1d7eaf18ba0b1b2cb88af6b00cd78cff150))

# [10.0.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v9.10.0...v10.0.0) (2026-03-08)


### Bug Fixes

* **CI:** Fixed the CI healthcheck ([fa74193](https://github.com/Jaal-Yantra-Textiles/v2/commit/fa7419343d32cbeb5792bb0e2cf1de36c88e7f46))
* **admin:** Fixed the design creation from the media toggle ([655fc0c](https://github.com/Jaal-Yantra-Textiles/v2/commit/655fc0c251ba83d99f6f93c43175b1889d51361a))
* **api:** Media Product ([7dfdbe3](https://github.com/Jaal-Yantra-Textiles/v2/commit/7dfdbe3bbaf1f4c985cc4becfe10f699e4861b36))
* sync pnpm-lock.yaml with qs ^6.14.2 in partner-ui ([f5d9f99](https://github.com/Jaal-Yantra-Textiles/v2/commit/f5d9f99ca6ae792f74faebc9d9cdee0c48115c79))


### Features

* **admin:** Fixed product creation ([070fbb5](https://github.com/Jaal-Yantra-Textiles/v2/commit/070fbb591c1de75b49cc6b2563433c67d4b5c149))


### BREAKING CHANGES

* **admin:**

# [9.10.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v9.9.0...v9.10.0) (2026-03-08)


### Bug Fixes

* **docs:** Docs fix ([aefcd37](https://github.com/Jaal-Yantra-Textiles/v2/commit/aefcd373af0867ab934bc501707f05496fb4de77))
* **api:** Fixed some build errors ([8cff26e](https://github.com/Jaal-Yantra-Textiles/v2/commit/8cff26e7f54aa8f4da0ee1302ea7a8ace62e4990))


### Features

* **api:** Ad Planning ([ceb4a1e](https://github.com/Jaal-Yantra-Textiles/v2/commit/ceb4a1eef665e3fa462b26d9034472a81c01fe3d))
* **api:** Product can be created from the Media now ([c08249e](https://github.com/Jaal-Yantra-Textiles/v2/commit/c08249ec1d25beeb87d43ea4a26192b3f0d7304d))
* **api:** Product Creation from Design ([a9de071](https://github.com/Jaal-Yantra-Textiles/v2/commit/a9de071dd2470e95a59f5b5cb7491c7d32722e00))

# [9.9.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v9.8.0...v9.9.0) (2026-03-07)


### Features

* **api:** AI try on ([387ef22](https://github.com/Jaal-Yantra-Textiles/v2/commit/387ef2203a1650487ac32e5590485db0a3849149))

# [9.8.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v9.7.0...v9.8.0) (2026-03-07)


### Features

* add PUT /store/custom/designs/:id for customer design updates ([974d9bd](https://github.com/Jaal-Yantra-Textiles/v2/commit/974d9bdaeeb0c60b4f3f9ac05613f97437a38322))

# [9.7.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v9.6.0...v9.7.0) (2026-03-06)


### Bug Fixes

* increase body size limit to 5MB for design create route ([2cc4792](https://github.com/Jaal-Yantra-Textiles/v2/commit/2cc4792acac95726480b238100c0164dd31ca35e))


### Features

* switch file provider from file-local to file-s3 ([1094405](https://github.com/Jaal-Yantra-Textiles/v2/commit/109440539d800f6bd526388cafb6f97fecdf6a38))

# [9.6.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v9.5.0...v9.6.0) (2026-03-06)


### Bug Fixes

* **api:** env var ([ca77c5d](https://github.com/Jaal-Yantra-Textiles/v2/commit/ca77c5d38bff3b9900a5f16152cda0ea0e6b3dae))
* **api:** Fashion Lib moodboard ([a3a6962](https://github.com/Jaal-Yantra-Textiles/v2/commit/a3a69623708b6bad25a1c05312c992a497abc20a))
* **admin:** Fixed social media upload for video support ([0cdf193](https://github.com/Jaal-Yantra-Textiles/v2/commit/0cdf193f8cb8ea6ff929662b8c2375c08a234636))


### Features

* add store-level presigned upload endpoint for design layer images ([9e96492](https://github.com/Jaal-Yantra-Textiles/v2/commit/9e96492302609b143666bd44e2e28c7f2787a5ba))
* **api:** Analytics and QR Generator ([883f727](https://github.com/Jaal-Yantra-Textiles/v2/commit/883f727a79eb57771e40b6432e396c3d1a5b06a4))

# [9.5.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v9.4.1...v9.5.0) (2026-03-06)


### Features

* **admin:** Hang Tags QR Gen ([f43878c](https://github.com/Jaal-Yantra-Textiles/v2/commit/f43878c26cb8805746ca58060990a10f2bcca6ae))

## [9.4.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v9.4.0...v9.4.1) (2026-03-05)


### Bug Fixes

* **api:** Visual Flow ([aec10bf](https://github.com/Jaal-Yantra-Textiles/v2/commit/aec10bf4d82135a7d229dafd384feb4ab32e0fa5))

# [9.4.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v9.3.2...v9.4.0) (2026-03-05)


### Bug Fixes

* **Mastra:** Model rotator ([6f7bd32](https://github.com/Jaal-Yantra-Textiles/v2/commit/6f7bd3255f463c5c54b3e3f88498e85370859f99))
* **api:** Try on stuff with the working api ([297ab96](https://github.com/Jaal-Yantra-Textiles/v2/commit/297ab968c1b75a5b6f89ef6595bec4923cf5d368))


### Features

* **Models:** rotators are now working ([04aebaa](https://github.com/Jaal-Yantra-Textiles/v2/commit/04aebaa0478861753b794de6434ef114f7fc5256))


### Reverts

* **CI:** Some work was added which was not intentional ([c47060e](https://github.com/Jaal-Yantra-Textiles/v2/commit/c47060e9824c219aba734b35fb5514a2fbcc66d2))

## [9.3.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v9.3.1...v9.3.2) (2026-03-04)


### Bug Fixes

* **api:** Client-controlled MIME type forwarded to fal.ai ([ac386e8](https://github.com/Jaal-Yantra-Textiles/v2/commit/ac386e8fa26499cb7a451cf61292efaf77e8189a))
* **CI:** ds store ([adf157d](https://github.com/Jaal-Yantra-Textiles/v2/commit/adf157d80249cdd19341279d06abc064dbed92ad))
* **admin:** Fixed the UI visual flow settings editor ([393d138](https://github.com/Jaal-Yantra-Textiles/v2/commit/393d138970e36ba4b50ea8f7bec0360eb77c4f4e))
* **api:** fixing the try on api 2 file ([fef481d](https://github.com/Jaal-Yantra-Textiles/v2/commit/fef481d0e6918f71ed4d27566b1f8159beb23ee0))
* **admin:** flow-editor.tsx ([c2fd3e6](https://github.com/Jaal-Yantra-Textiles/v2/commit/c2fd3e6d5c84a4ce8b2d0a34be16f39fd7c8d3ec))
* **api:** Garment → stage.toBlob() (raw binary Blob) + face → File (already binary) → both sent as ([2214afd](https://github.com/Jaal-Yantra-Textiles/v2/commit/2214afd89dee891c43a63d60da08c33b4e3047ca))

## [9.3.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v9.3.0...v9.3.1) (2026-03-04)


### Bug Fixes

* **workflows:** Fixed the inventory order workflow ([fd9629f](https://github.com/Jaal-Yantra-Textiles/v2/commit/fd9629ff4fa93e78ebbd937265945ff447874f1a))

# [9.3.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v9.2.0...v9.3.0) (2026-03-04)


### Bug Fixes

* **api:** inbound-mails ([807b90b](https://github.com/Jaal-Yantra-Textiles/v2/commit/807b90b50b0319c4185a9053594af4053f68e10f))


### Features

* **api:** inbound-emails ([2add2a0](https://github.com/Jaal-Yantra-Textiles/v2/commit/2add2a0242d97db79856d4de82268c89e0e71405))

# [9.2.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v9.1.1...v9.2.0) (2026-03-04)


### Bug Fixes

* **api:** Try on stuff with the working api ([5de1119](https://github.com/Jaal-Yantra-Textiles/v2/commit/5de1119bdddca47fa9603bc8084f6e717f68b26b))


### Features

* **AI:** trying on API's ([d0600d3](https://github.com/Jaal-Yantra-Textiles/v2/commit/d0600d3603d3d444476e99e9dae5fb3e1b475f5b))


### Reverts

* **CI:** Some work was added which was not intentional ([edfa0b3](https://github.com/Jaal-Yantra-Textiles/v2/commit/edfa0b34bda081b14c752a702d12838984b55920))

## [9.1.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v9.1.0...v9.1.1) (2026-03-03)


### Bug Fixes

* **api:** fixing the module resolution error at the build ([94f487d](https://github.com/Jaal-Yantra-Textiles/v2/commit/94f487dca15cc2cc813bc515fc8c6e7b047eb068))
* **api:** Workflows with Inbound Mail settings where we can recieve external orders that we place for the inventory and inbventory will be created automagically ([ac51746](https://github.com/Jaal-Yantra-Textiles/v2/commit/ac51746a855f5518ecbb7870165892fd10b2ec40))

# [9.1.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v9.0.0...v9.1.0) (2026-03-01)


### Bug Fixes

* **workflows:** Fixed workflow run type script inference ([c734611](https://github.com/Jaal-Yantra-Textiles/v2/commit/c734611a4efaf2def2fd085fdc3a529d05b34655))


### Features

* **api:** Visual editor inside the web view ([268a5f3](https://github.com/Jaal-Yantra-Textiles/v2/commit/268a5f36e105c5c95a2dbf2059d0b04e86091296))

# [9.0.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.16.1...v9.0.0) (2026-03-01)


### Bug Fixes

* **partner-ui:** Date filter in the inventory ficed ([0d49a5c](https://github.com/Jaal-Yantra-Textiles/v2/commit/0d49a5c8a9b182018ddd6ed6b5feefe12ad68949))
* **partner-ui:** DateFilter ([cb22caa](https://github.com/Jaal-Yantra-Textiles/v2/commit/cb22caaa3af7b08bde2fe9e141681956b2c98ae2))
* **docs:** Fixed the loading of the payment methods. ([12514e9](https://github.com/Jaal-Yantra-Textiles/v2/commit/12514e95993a2634640bd287e657b81e5c8848ef))
* **api:** Fixed the logic for the invo logic ([c4faaac](https://github.com/Jaal-Yantra-Textiles/v2/commit/c4faaac94dfe9ff6f16f24fb5bafd2b31451c06d))
* **workflows:** fixed the service tye ([6221256](https://github.com/Jaal-Yantra-Textiles/v2/commit/622125661135f424d7f6fb941c2318bf8ede9eca))
* **workflows:** Fixed the type issue ([dcee2af](https://github.com/Jaal-Yantra-Textiles/v2/commit/dcee2afc211b356f2b4d9797b5f77925f88c99ae))
* **scripts:** fixed yarn to pnpm ([94f7075](https://github.com/Jaal-Yantra-Textiles/v2/commit/94f7075bf2486f1e2853240f33510c72df23ac2a))
* **invo:** Inventory order line logic fixed ([6b1c4ad](https://github.com/Jaal-Yantra-Textiles/v2/commit/6b1c4ad753810edd8d10a6ce0e8163f2e3a9571a))


### Code Refactoring

* **api:** yarn --> to pnpm to smoothen some stuff out ([35dfd17](https://github.com/Jaal-Yantra-Textiles/v2/commit/35dfd173a91db59195d9f6710fdf0a0b52cec0be))


### Features

* **api:** Payment intent at the inventory order ([35b354b](https://github.com/Jaal-Yantra-Textiles/v2/commit/35b354be956892e253a5cfa6eedd2071cc2d4cdb))
* **api:** Raw material SKU label generation ([9a04723](https://github.com/Jaal-Yantra-Textiles/v2/commit/9a04723e45f6870a846d1e45862751fbc0def0c8))


### BREAKING CHANGES

* **api:** 
* **api:**

## [8.16.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.16.0...v8.16.1) (2026-02-08)


### Bug Fixes

* **build:** ci build error fix ([8e3ca1d](https://github.com/Jaal-Yantra-Textiles/v2/commit/8e3ca1d2c10cf4a0ef6a1f2754f08737120e7ebb))
* **Build:** module enot registered ([8bf44fa](https://github.com/Jaal-Yantra-Textiles/v2/commit/8bf44fabc9cf0b12960d81bf0d25b2fc8b4c1436))

# [8.16.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.15.0...v8.16.0) (2026-02-07)


### Features

* **admin:** Docs for better clarity and users ([ea03209](https://github.com/Jaal-Yantra-Textiles/v2/commit/ea03209158e9801fbf99246e0060e42488a666ba))

# [8.15.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.14.1...v8.15.0) (2026-02-07)


### Bug Fixes

* **scripts:** Build fixes and other scripts related fixes ([cc1736d](https://github.com/Jaal-Yantra-Textiles/v2/commit/cc1736db7dcff9de23e4f82e6dc995901f71a686))


### Features

* consolidate AI chat, add spec DB storage, ad-planning, and platform features ([92bc280](https://github.com/Jaal-Yantra-Textiles/v2/commit/92bc280bbfef1480ea1e24b4db134bb453d20048))
* **api:** Header with "Ad Planning & Attribution" title ([30e6044](https://github.com/Jaal-Yantra-Textiles/v2/commit/30e60447ed61ed651b0bc664a82a492a9c722a29))

## [8.14.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.14.0...v8.14.1) (2026-01-09)


### Bug Fixes

* **docs:** Design customer link ([1a3a812](https://github.com/Jaal-Yantra-Textiles/v2/commit/1a3a812bdd225dba4b85574ab9dd93a75adc6351))

# [8.14.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.13.0...v8.14.0) (2026-01-09)


### Features

* **api:** Design to cart API ([833affe](https://github.com/Jaal-Yantra-Textiles/v2/commit/833affe0a01c1853f080fc4bf769cf1c9ca8a134))

# [8.13.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.12.1...v8.13.0) (2026-01-09)


### Features

* **api:** AI Image gen ([61b0c42](https://github.com/Jaal-Yantra-Textiles/v2/commit/61b0c42901c07d27fa75662d3f2e7f14676ae7e6))

## [8.12.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.12.0...v8.12.1) (2026-01-08)


### Bug Fixes

* **workflows:** Image Gen workflows using Mistral AI ([a88b2bc](https://github.com/Jaal-Yantra-Textiles/v2/commit/a88b2bcd99247f6757d8e6a78bd6bf466bfbbe87))

# [8.12.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.11.0...v8.12.0) (2026-01-07)


### Bug Fixes

* **Package:** fixed the aisdk package ([8ade5be](https://github.com/Jaal-Yantra-Textiles/v2/commit/8ade5be1700ff96ba3bcace015f9e3038d23ccc8))


### Features

* **api:** Image Gen API ([17313d6](https://github.com/Jaal-Yantra-Textiles/v2/commit/17313d6216cb7c1fb60b96a16ff43ff1c3270e75))

# [8.11.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.10.2...v8.11.0) (2026-01-06)


### Features

* **api:** UI Custom Filter View for ease ([a299769](https://github.com/Jaal-Yantra-Textiles/v2/commit/a299769c4a1eeb35a91318e2c9c2be3133a6d54f))

## [8.10.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.10.1...v8.10.2) (2026-01-04)


### Bug Fixes

* **admin:** Geocoding address null summary issue ([ec6c292](https://github.com/Jaal-Yantra-Textiles/v2/commit/ec6c292d9313d4333afab35beb5833a68d7a7216))

## [8.10.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.10.0...v8.10.1) (2026-01-04)

# [8.10.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.9.0...v8.10.0) (2026-01-04)


### Features

* **admin:** Production Runs ([554cbeb](https://github.com/Jaal-Yantra-Textiles/v2/commit/554cbeb2815155bc31aa6c0404927d7e65dc7744))

# [8.9.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.8.0...v8.9.0) (2026-01-04)


### Features

* **api:** Production runs and Mobile App for the storefront ([3353486](https://github.com/Jaal-Yantra-Textiles/v2/commit/3353486faeb23f252c5349e23f94544663d3146e))

# [8.8.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.7.0...v8.8.0) (2026-01-02)


### Features

* **api:** Forms recording on various parts of commerce is now supported ([b92d878](https://github.com/Jaal-Yantra-Textiles/v2/commit/b92d87808d6066c867372d8dc144b004f8e3cb86))

# [8.7.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.6.2...v8.7.0) (2026-01-01)


### Bug Fixes

* **admin:** Meta ads with toast ([1431bb5](https://github.com/Jaal-Yantra-Textiles/v2/commit/1431bb5fa492e63e627169aa347f9138e28cde50))
* **api:** Social service type fix ([e006c44](https://github.com/Jaal-Yantra-Textiles/v2/commit/e006c44b724879225b3bb01eb43d4f5e9be20e92))


### Features

* **api:** Meta ads insight depth level supported to store in the DB ([725fce9](https://github.com/Jaal-Yantra-Textiles/v2/commit/725fce9ccda31ca876d59499395b7b31cd8db6dc))

## [8.6.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.6.1...v8.6.2) (2026-01-01)


### Bug Fixes

* **api:** Seed email templates, and the middleware.ts for the validators inside the partners API ([1e10118](https://github.com/Jaal-Yantra-Textiles/v2/commit/1e10118a9c12328dd7fe202f07d2d8f850b3ca85))

## [8.6.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.6.0...v8.6.1) (2025-12-31)


### Bug Fixes

* **admin:** Fixed the admin to send retry with updated information or data ([b78b5a0](https://github.com/Jaal-Yantra-Textiles/v2/commit/b78b5a0e015657e423ff337c5bf1fdae98e5fa3a))

# [8.6.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.5.1...v8.6.0) (2025-12-31)


### Bug Fixes

* **api:** Notification retry method now avaialble with the feed ([2529c7f](https://github.com/Jaal-Yantra-Textiles/v2/commit/2529c7f03114aae05771416acbaf8d02b1cc8bf7))
* **admin:** Sending notification with retry feed fix ([d6a33e8](https://github.com/Jaal-Yantra-Textiles/v2/commit/d6a33e80392f6464f0fa58b6013802e2bf9aa7d6))


### Features

* **api:** Adming notifications to search the email failed options to be retried ([a9684c0](https://github.com/Jaal-Yantra-Textiles/v2/commit/a9684c01deb89b424c397c9cb5344db7acfdcebf))

## [8.5.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.5.0...v8.5.1) (2025-12-30)

# [8.5.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.4.2...v8.5.0) (2025-12-27)


### Features

* **api:** Admin API for the persons making dynamic calls to the resources registry ([cbb54e9](https://github.com/Jaal-Yantra-Textiles/v2/commit/cbb54e94544bfd1e5f887c54968f8c0a546b2094))

## [8.4.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.4.1...v8.4.2) (2025-12-26)


### Bug Fixes

* **workflows:** The notification payload now includes the normalized tracking_numbers/tracking_links, Handlebars pre-rendered HTML with the helpers (dates, money, etc.), and all the shipment/order context we expect. ([3ce1767](https://github.com/Jaal-Yantra-Textiles/v2/commit/3ce1767363408c4831cb528e74caa4a64a6aca1b))

## [8.4.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.4.0...v8.4.1) (2025-12-25)


### Bug Fixes

* **admin:** Implemented blob-based downloading in apps/media-gallery/index.html, so “Download All” and per-item downloads fetch each file ([cc51009](https://github.com/Jaal-Yantra-Textiles/v2/commit/cc51009d0e1d5e5f3ba777871f642ad8ecd186e5))

# [8.4.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.3.0...v8.4.0) (2025-12-21)


### Bug Fixes

* **Media Gallery:** Fixed media download support ([73a741b](https://github.com/Jaal-Yantra-Textiles/v2/commit/73a741be815b700c48e2b4412b1551d3e2e5bacd))
* **Media Gallery:** Fixed meta tags ([9f75b53](https://github.com/Jaal-Yantra-Textiles/v2/commit/9f75b538aa3a7de1447b6358cc8fab71cc3ef105))
* **admin:** Fixed the copy URL path ([3be4d46](https://github.com/Jaal-Yantra-Textiles/v2/commit/3be4d46f3bd635794b90fdcb15c594c352d8cbe0))
* **Media Gallery:** Fixed the env var ([7acba66](https://github.com/Jaal-Yantra-Textiles/v2/commit/7acba66cdab37aaf55e9fac882c1603a3f754cd6))
* **Media Gallery:** Fixed the mov support ([95133bd](https://github.com/Jaal-Yantra-Textiles/v2/commit/95133bdc34e51122e0da12c9cc1e0999ad549c84))


### Features

* **api:** Media gallery on public support ([dccad45](https://github.com/Jaal-Yantra-Textiles/v2/commit/dccad45a5ac59d0db7c51b491fafe10cc70babb3))

# [8.3.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.2.3...v8.3.0) (2025-12-21)


### Features

* **admin:** Product views on the UI ([18ffd9d](https://github.com/Jaal-Yantra-Textiles/v2/commit/18ffd9dee024c0a7038959fd3e9e232a833d95d1))

## [8.2.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.2.2...v8.2.3) (2025-12-21)

## [8.2.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.2.1...v8.2.2) (2025-12-20)


### Bug Fixes

* **admin:** Fixed the ai v2 dictionary ([957bf5d](https://github.com/Jaal-Yantra-Textiles/v2/commit/957bf5d35502bf5cb84618c6d529dee528273c99))

## [8.2.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.2.0...v8.2.1) (2025-12-20)


### Bug Fixes

* **admin:** The module resolver error fixed ([a79fd99](https://github.com/Jaal-Yantra-Textiles/v2/commit/a79fd990c03ba4522c288de0d71764df407a7319))

# [8.2.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.1.0...v8.2.0) (2025-12-20)


### Features

* **api:** Ai v2 ([533f65d](https://github.com/Jaal-Yantra-Textiles/v2/commit/533f65da64c8df78de062c5fa7bee3386973adc4))

# [8.1.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.0.2...v8.1.0) (2025-12-16)


### Features

* **api:** AI general chat UI and API fix ([930a530](https://github.com/Jaal-Yantra-Textiles/v2/commit/930a53048f9f6536ffe3aa34ea7bcac7e9916463))

## [8.0.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.0.1...v8.0.2) (2025-12-16)


### Bug Fixes

* **admin:** Code editor modal fix ([f13df56](https://github.com/Jaal-Yantra-Textiles/v2/commit/f13df5602a9cbb14736b754f72b539793fc704c4))
* **api:** Mastra agent lib update ([0413706](https://github.com/Jaal-Yantra-Textiles/v2/commit/041370618a1184b0fb7d1d162349c9eddabefee5))

## [8.0.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v8.0.0...v8.0.1) (2025-12-16)

# [8.0.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v7.3.6...v8.0.0) (2025-12-15)


### Bug Fixes

* **api:** Code exection with NPM packages ([30d56fb](https://github.com/Jaal-Yantra-Textiles/v2/commit/30d56fbdac98722a6de863a0ddd1ad9e31d23c8a))
* **api:** Comments api now shows 404 instead of 403 ([21f6f10](https://github.com/Jaal-Yantra-Textiles/v2/commit/21f6f10acfbb213f2f39c26d673edd32db450c82))
* **api:** Fixed password update ([abb8e1e](https://github.com/Jaal-Yantra-Textiles/v2/commit/abb8e1e8387e2b0d30ff285bfa7c0c6e73fe1917))
* **admin:** Fixed the inventory line to show title ([ae3d3ba](https://github.com/Jaal-Yantra-Textiles/v2/commit/ae3d3ba8fd25f968de1dda50902c9eed06dff77a))
* **api:** Fixed the issue at the testing ([04853e3](https://github.com/Jaal-Yantra-Textiles/v2/commit/04853e31088a0a423b74e46538e23f9c999ccbf1))
* **api:** Fixed the route settings api and build issue ([1378607](https://github.com/Jaal-Yantra-Textiles/v2/commit/137860777231a8aac30c8e837ebcfe609d64c6c3))
* **api:** Removed fallback + legacy helpers from the partners api ([d88d82b](https://github.com/Jaal-Yantra-Textiles/v2/commit/d88d82bec1ecbf7d2338e17310146efafe925d53))
* **api:** Routine code change ([020be62](https://github.com/Jaal-Yantra-Textiles/v2/commit/020be628e8799473fb8417c1ac3d794da8335285))
* **api:** visual flow and media route ([0066ca0](https://github.com/Jaal-Yantra-Textiles/v2/commit/0066ca0bbbe36d0ba19b06e4aa861771e6f06f09))


### Code Refactoring

* **admin:** Fixed the material item modal ([29e8eb2](https://github.com/Jaal-Yantra-Textiles/v2/commit/29e8eb24da7618a373999986231451d55556b753))


### Features

* **api:** Metadata fix returning appropriate entities ([f5bff14](https://github.com/Jaal-Yantra-Textiles/v2/commit/f5bff149b5deedcd9806cd760d4c84240cbb5b1e))
* **PartnerUI:** new partner UI as apps ([37e6bb9](https://github.com/Jaal-Yantra-Textiles/v2/commit/37e6bb9257848bdb1bee045d691c7848f0e96456))
* **api:** Partner Ui as apps ([962ff44](https://github.com/Jaal-Yantra-Textiles/v2/commit/962ff441b7e60e1df06fd92a78982bee331035b8))


### BREAKING CHANGES

* **admin:**

## [7.3.6](https://github.com/Jaal-Yantra-Textiles/v2/compare/v7.3.5...v7.3.6) (2025-12-10)


### Bug Fixes

* **api:** Fixed operations db issues with HTTP req and code editor ([0793223](https://github.com/Jaal-Yantra-Textiles/v2/commit/07932232f332bc09f74ec59633fcbdb3e62f5f9d))

## [7.3.5](https://github.com/Jaal-Yantra-Textiles/v2/compare/v7.3.4...v7.3.5) (2025-12-09)

## [7.3.4](https://github.com/Jaal-Yantra-Textiles/v2/compare/v7.3.3...v7.3.4) (2025-12-09)


### Bug Fixes

* **api:** add execute_code and trigger flow to operation type in DB ([a629a9b](https://github.com/Jaal-Yantra-Textiles/v2/commit/a629a9bb942f379d82d563a8b9129fa43a8b8628))

## [7.3.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v7.3.2...v7.3.3) (2025-12-09)


### Bug Fixes

* **Module:** Fixed module resolution in the prod ([4b0a1e9](https://github.com/Jaal-Yantra-Textiles/v2/commit/4b0a1e9359a41a9535064af8cf4fdd059ffe9793))

## [7.3.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v7.3.1...v7.3.2) (2025-12-09)


### Bug Fixes

* **api:** Visual flow config and file path change ([4e91071](https://github.com/Jaal-Yantra-Textiles/v2/commit/4e910712c71239cb51542c5066229ac0c8940796))

## [7.3.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v7.3.0...v7.3.1) (2025-12-08)

# [7.3.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v7.2.1...v7.3.0) (2025-12-08)


### Features

* **admin:** Fixed the admin layout of visual flow builder ([dfab2f8](https://github.com/Jaal-Yantra-Textiles/v2/commit/dfab2f840a81996f33ca6c618eb30cd9c628061a))
* **api:** Visual Flow Builder ([383549d](https://github.com/Jaal-Yantra-Textiles/v2/commit/383549d8b9a8a90e6b995585299debcc3c287c84))

## [7.2.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v7.2.0...v7.2.1) (2025-12-07)


### Bug Fixes

* **workflows:** Refresh Token Better handling ([fd0050f](https://github.com/Jaal-Yantra-Textiles/v2/commit/fd0050f9f89cfe8a4bf006713c7c36eb48ca3198))

# [7.2.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v7.1.0...v7.2.0) (2025-12-07)


### Features

* **api:** Fixed the meta ads API ([3efd926](https://github.com/Jaal-Yantra-Textiles/v2/commit/3efd926d75ee62cd0f8157d42ae7092f2bbb1ae0))

# [7.1.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v7.0.0...v7.1.0) (2025-12-07)


### Features

* **api:** Meta Ads Sync in Dashboard ([f6c2a63](https://github.com/Jaal-Yantra-Textiles/v2/commit/f6c2a63d32ac37c7a49ed290c592819fa5c20008))

# [7.0.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.39.4...v7.0.0) (2025-12-07)


### Features

* **api:** Social meta leads now enabled for ads tracking ([bded6c4](https://github.com/Jaal-Yantra-Textiles/v2/commit/bded6c41055f12c01211c643059b6a65757fd809))


### BREAKING CHANGES

* **api:**

## [6.39.4](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.39.3...v6.39.4) (2025-12-06)


### Bug Fixes

* **api:** refresh token mismatch hit sequence fixed ([32cf24b](https://github.com/Jaal-Yantra-Textiles/v2/commit/32cf24b3db97f5f9006d7ddf2aa1c4f3bc4b84b8))

## [6.39.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.39.2...v6.39.3) (2025-12-06)


### Bug Fixes

* **workflows:** X publishing success ([1aa28a7](https://github.com/Jaal-Yantra-Textiles/v2/commit/1aa28a7c197ef6910788704dcaae1b718d99085e))

## [6.39.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.39.1...v6.39.2) (2025-12-06)


### Bug Fixes

* **api:** Fixed the publish item failing because of pageID ([4fee8f9](https://github.com/Jaal-Yantra-Textiles/v2/commit/4fee8f9433b79b8a9802ee25a00301f53d9c7732))

## [6.39.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.39.0...v6.39.1) (2025-12-06)


### Bug Fixes

* **api:** Social Post sync insights ([f8fa41e](https://github.com/Jaal-Yantra-Textiles/v2/commit/f8fa41e8e0a082ffb309767f7482680f930f02ca))

# [6.39.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.38.4...v6.39.0) (2025-12-06)


### Features

* **api:** Publishing social post with configuration ([187f9fa](https://github.com/Jaal-Yantra-Textiles/v2/commit/187f9fab1510099ff59c39148176625e6a68e3d2))

## [6.38.4](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.38.3...v6.38.4) (2025-12-06)


### Bug Fixes

* **workflows:** Direct smart retry and tweet , etsy exchange oauth ([c722a74](https://github.com/Jaal-Yantra-Textiles/v2/commit/c722a74266dbac33ff195364404d80667ddac199))
* **social:** Fixed instgram delay ([a78df83](https://github.com/Jaal-Yantra-Textiles/v2/commit/a78df83b6cbdc6fb5be0601a348f04b15090a2c9))
* **admin:** Social sync insights ([faf231d](https://github.com/Jaal-Yantra-Textiles/v2/commit/faf231dc6c193290f4871c759a3e7c31262f8dc3))

## [6.38.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.38.2...v6.38.3) (2025-12-04)


### Bug Fixes

* **Mastra:** fixed the mastra product description image retreival ([0d68437](https://github.com/Jaal-Yantra-Textiles/v2/commit/0d68437d9642b9cae9aff22e47c86a00b08b03dc))

## [6.38.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.38.1...v6.38.2) (2025-12-04)


### Bug Fixes

* **admin:** Fixed the people filtering search inside the product ([ee7b663](https://github.com/Jaal-Yantra-Textiles/v2/commit/ee7b663c69632991167c525f3ddd6d8b078520b8))

## [6.38.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.38.0...v6.38.1) (2025-12-04)

# [6.38.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.37.0...v6.38.0) (2025-12-04)


### Features

* **api:** Fixed the image loading to load memory responsive images ([edb0730](https://github.com/Jaal-Yantra-Textiles/v2/commit/edb0730597da4c58c37f296a6d40c4407cd3f751))

# [6.37.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.36.0...v6.37.0) (2025-12-03)


### Features

* **api:** Design page api fix and new feature ([cf0da19](https://github.com/Jaal-Yantra-Textiles/v2/commit/cf0da1997604a8a08682b0f0d159993069a5691b))

# [6.36.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.35.1...v6.36.0) (2025-12-03)


### Bug Fixes

* **admin:** Fixed the admin oauth return url in the UI ([628434f](https://github.com/Jaal-Yantra-Textiles/v2/commit/628434fc646fc2eb2b842b7a4894a56e344ee7ee))


### Features

* **api:** Raw materials api exposing data to stores ([da0d4b5](https://github.com/Jaal-Yantra-Textiles/v2/commit/da0d4b5027e04d9fb5efa9d09cd0c99913a8f878))

## [6.35.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.35.0...v6.35.1) (2025-11-28)


### Bug Fixes

* **api and UI:** Partner and UI fix ([9e73da8](https://github.com/Jaal-Yantra-Textiles/v2/commit/9e73da87d2c6e4595c129719f51eca9205c78a72))

# [6.35.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.34.0...v6.35.0) (2025-11-28)


### Features

* **api:** Social platform api overhaul ([924347b](https://github.com/Jaal-Yantra-Textiles/v2/commit/924347bff901d7c407cd063ab1161c9b1a1f7841))
* **api:** Social publishing and partner api fix ([8b3256c](https://github.com/Jaal-Yantra-Textiles/v2/commit/8b3256c2594492199bd856ef80637a0259db20b0))

# [6.34.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.33.2...v6.34.0) (2025-11-18)


### Bug Fixes

* **admin:** fixed the admin totalCount ([a909a58](https://github.com/Jaal-Yantra-Textiles/v2/commit/a909a5860b0b592047ec093165475ad151295551))


### Features

* **api:** Socials with twitter services online now ([cd62a46](https://github.com/Jaal-Yantra-Textiles/v2/commit/cd62a46a607a3238b25639c221a05b5a44af1377))

## [6.33.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.33.1...v6.33.2) (2025-11-17)


### Bug Fixes

* **admin:** fixed the map data returning settings ([1a889a2](https://github.com/Jaal-Yantra-Textiles/v2/commit/1a889a2e7910da488171aa9b96f57619d1c9fa17))

## [6.33.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.33.0...v6.33.1) (2025-11-17)


### Bug Fixes

* **api:** Agreement now renamed to agreements ([dafa4ef](https://github.com/Jaal-Yantra-Textiles/v2/commit/dafa4ef25ccd76e995b7b572296d2b966afb66fe))

# [6.33.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.32.2...v6.33.0) (2025-11-17)


### Features

* **api:** Socials , initial fetch loader, fail try again on socials ([36671e8](https://github.com/Jaal-Yantra-Textiles/v2/commit/36671e813886c7d483e24abb81cc99cdb3ebee5b))

## [6.32.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.32.1...v6.32.2) (2025-11-15)


### Bug Fixes

* **workflows:** Fixed the publish both token issue at the fb insta ([0b7bc8b](https://github.com/Jaal-Yantra-Textiles/v2/commit/0b7bc8bc08a9d7d41f35b7c7753ce50f96ad1364))
* **api:** Signature issue resolved for the socials ([5903d61](https://github.com/Jaal-Yantra-Textiles/v2/commit/5903d61109e3f25655961122d95a5ce8ce842b30))

## [6.32.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.32.0...v6.32.1) (2025-11-15)


### Bug Fixes

* **scripts:** Fixed git scripts one command workflow ([d2b29b2](https://github.com/Jaal-Yantra-Textiles/v2/commit/d2b29b24af37df047b38dfbe935fc55059cbf6f3))

# [6.32.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.31.2...v6.32.0) (2025-11-15)


### Features

* **Esty:** Product now support etsy sync ([8be1c26](https://github.com/Jaal-Yantra-Textiles/v2/commit/8be1c26c95d60acce85b24ab57bb0eed0d187720))
* **Media:** Upload now efficiently smoothen out ([4ce8e8e](https://github.com/Jaal-Yantra-Textiles/v2/commit/4ce8e8ef8c86eafd229fb730ecb3d8cda6903985))

## [6.31.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.31.1...v6.31.2) (2025-11-13)


### Bug Fixes

* **Web:** blog route fix with get filters ([517efaf](https://github.com/Jaal-Yantra-Textiles/v2/commit/517efaf7b97ec8e3cb323fa45c3da53037f708d2))
* **Blogs:** Old array to new format ([2e609ba](https://github.com/Jaal-Yantra-Textiles/v2/commit/2e609ba9fb9ced6033f8e7b73edf74410ebb50bb))

## [6.31.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.31.0...v6.31.1) (2025-11-13)


### Bug Fixes

* **Website Blocks:** Editor fixed to use the JSON editor ([45c4669](https://github.com/Jaal-Yantra-Textiles/v2/commit/45c4669ba9a766e5bf99135f1194336ab1a8a07a))
* **Blog block:** fixed the blog block ([81303e0](https://github.com/Jaal-Yantra-Textiles/v2/commit/81303e0b048787b830ece71731fab0b25d6f54df))

# [6.31.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.30.1...v6.31.0) (2025-11-12)


### Features

* **Custom Analytics:** fixed custom analytics inside to show maps ([db375a1](https://github.com/Jaal-Yantra-Textiles/v2/commit/db375a1e305b16127778c6265323e2446116ac39))

## [6.30.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.30.0...v6.30.1) (2025-11-12)


### Bug Fixes

* **actions:** update analytics deployment to use S3-compatible credentials ([0b2bf22](https://github.com/Jaal-Yantra-Textiles/v2/commit/0b2bf228b6089fdfd9504ea2471e37a524aaedc9))

# [6.30.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.29.0...v6.30.0) (2025-11-12)


### Bug Fixes

* **Middlewares:** Fixed the cors header settings ([7bc6323](https://github.com/Jaal-Yantra-Textiles/v2/commit/7bc6323e18b61174243bca55e8c3ea8d31524c40))


### Features

* **Github:** Actions for deploying the analytics js ([c0d80cf](https://github.com/Jaal-Yantra-Textiles/v2/commit/c0d80cfbeed9f1f75d5400666bfae2d59abe9845))

# [6.29.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.28.1...v6.29.0) (2025-11-12)


### Features

* **Web:** Cors setting for get and options ([c06a878](https://github.com/Jaal-Yantra-Textiles/v2/commit/c06a878d1c2614de2256740da6209f7817c64be7))

## [6.28.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.28.0...v6.28.1) (2025-11-11)


### Bug Fixes

* **Medias:** User upload manager hook replaced ([b1b41c0](https://github.com/Jaal-Yantra-Textiles/v2/commit/b1b41c0fbc78032f6e45b9898982c7982039ca0a))

# [6.28.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.27.2...v6.28.0) (2025-11-11)


### Bug Fixes

* **Custom Analytics:** Removed the trailing slash ([9269f6c](https://github.com/Jaal-Yantra-Textiles/v2/commit/9269f6c3eecd61054347dbfd6622d401e3dec872))


### Features

* **Custom Analytics:** Polished UI to view analtyical data ([ad12c6e](https://github.com/Jaal-Yantra-Textiles/v2/commit/ad12c6e1e7282e4df7d66275dbe580dc4a05021c))

## [6.27.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.27.1...v6.27.2) (2025-11-10)


### Bug Fixes

* **Websocket:** fixed the websocket slash issue ([91e0be1](https://github.com/Jaal-Yantra-Textiles/v2/commit/91e0be1c0c7d304491afd79d5728d64c8bb8f8ca))
* **Socials:** Posting instagram and faecbook can multi-select images ([035386e](https://github.com/Jaal-Yantra-Textiles/v2/commit/035386e88e37125cf113bf4ebd150150410ea06e))

## [6.27.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.27.0...v6.27.1) (2025-11-10)


### Bug Fixes

* **Custom Analytics:** Fixed the api url for the live session tracking ([a9ac421](https://github.com/Jaal-Yantra-Textiles/v2/commit/a9ac421769ed31ff2bf6b5e9534cecf536a1c593))

# [6.27.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.26.0...v6.27.0) (2025-11-10)


### Bug Fixes

* **Custom Analytics:** Custom Analytics to replace the plausible script ([78290f6](https://github.com/Jaal-Yantra-Textiles/v2/commit/78290f67da8145dd856419f591c19d521e8834c8))


### Features

* **Feedback:** Module feedback for the partnet and inventory order fixed ([4fc2e7d](https://github.com/Jaal-Yantra-Textiles/v2/commit/4fc2e7d06ec79c68e9a84085605ccd0706d3bc06))

# [6.26.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.25.13...v6.26.0) (2025-11-08)


### Bug Fixes

* **images:** Transformation fix for the url jyt ([7bbb1e5](https://github.com/Jaal-Yantra-Textiles/v2/commit/7bbb1e59fdf347eb69349057eeecf256f4740860))


### Features

* **Socials:** Social medias can store returning data from the post ([0ab504c](https://github.com/Jaal-Yantra-Textiles/v2/commit/0ab504c4cb2c6ec17f5edb04c62f16558ecd3af2))

## [6.25.13](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.25.12...v6.25.13) (2025-11-08)


### Bug Fixes

* **Social:** Instagram acess token ([87d2e2a](https://github.com/Jaal-Yantra-Textiles/v2/commit/87d2e2af11bc09b93e09934d231905de276c38f5))

## [6.25.12](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.25.11...v6.25.12) (2025-11-07)


### Bug Fixes

* **Social:** page id publishing fix for both ([b01399d](https://github.com/Jaal-Yantra-Textiles/v2/commit/b01399d4d5233a7d78a7fe8a01f49fd8eed0a418))
* **Socials:** pageID fix ([eb51698](https://github.com/Jaal-Yantra-Textiles/v2/commit/eb5169806bd4c5bc3d0a893ebd7f9137778ab7df))

## [6.25.11](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.25.10...v6.25.11) (2025-11-07)


### Bug Fixes

* **Socials:** Facebook social media post link bug fix ([e9794a7](https://github.com/Jaal-Yantra-Textiles/v2/commit/e9794a7dc071418bb694ec92a00d3b4b2775ce6d))
* **Social:** page ID social publishing fix ([e90625d](https://github.com/Jaal-Yantra-Textiles/v2/commit/e90625ddae4cb24ae3e2e7d5c70c5ce2cb1a221c))

## [6.25.10](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.25.9...v6.25.10) (2025-11-07)


### Bug Fixes

* **Socials:** page_id and auto publish text fix ([578757c](https://github.com/Jaal-Yantra-Textiles/v2/commit/578757c242c3154602ab3de40bd8f0e40bc6553a))

## [6.25.9](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.25.8...v6.25.9) (2025-11-06)

## [6.25.8](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.25.7...v6.25.8) (2025-11-06)


### Bug Fixes

* **Partner:** Fixing the partner tasks UI and API ([386f622](https://github.com/Jaal-Yantra-Textiles/v2/commit/386f622c57df1d3a70a7aa8f223981c41092e59f))

## [6.25.7](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.25.6...v6.25.7) (2025-11-06)


### Bug Fixes

* **Package:** ORM Fix code for the pacakge ([5ba3b30](https://github.com/Jaal-Yantra-Textiles/v2/commit/5ba3b30eec843f6d5022245121c4bac6cb7fe0f8))

## [6.25.6](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.25.5...v6.25.6) (2025-11-06)


### Bug Fixes

* **Package:** Orm fix package removed ([cd0ec1e](https://github.com/Jaal-Yantra-Textiles/v2/commit/cd0ec1e1cf644ffeccf33ee0691175aa3773fbf0))

## [6.25.5](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.25.4...v6.25.5) (2025-11-06)


### Bug Fixes

* **type script:** fixed the typescript error ([3ab722a](https://github.com/Jaal-Yantra-Textiles/v2/commit/3ab722a42b3c393ecb9efaaecbe78c5e5d856637))

## [6.25.4](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.25.3...v6.25.4) (2025-11-05)


### Bug Fixes

* **Partner:** fixed login issues at the partner level ([bb0f231](https://github.com/Jaal-Yantra-Textiles/v2/commit/bb0f2310fdac33f0a4eab9f2107449bb7a0bdebe))
* **Partner:** Old Auth scope fixed ([f2bc202](https://github.com/Jaal-Yantra-Textiles/v2/commit/f2bc2029e5acfd97e64cdf033bcb2a6f888c5d33))

## [6.25.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.25.2...v6.25.3) (2025-11-05)


### Bug Fixes

* **Partner:** fixing the login and logut partner issue ([8e9686b](https://github.com/Jaal-Yantra-Textiles/v2/commit/8e9686b11a78f8ba47791d0c7f8a4974c0918e13))

## [6.25.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.25.1...v6.25.2) (2025-11-05)


### Bug Fixes

* **Partner:** Fixed cookies ([7a86cde](https://github.com/Jaal-Yantra-Textiles/v2/commit/7a86cdea2a5603cf98d50ec35ad8d1caca2f6b91))

## [6.25.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.25.0...v6.25.1) (2025-11-05)


### Bug Fixes

* **Partner:** fixed the build ([6d91449](https://github.com/Jaal-Yantra-Textiles/v2/commit/6d914497b065e18b2510df8820b665811c15defd))
* **2:** Fixed the prod issue with indexing engine ([bb6c675](https://github.com/Jaal-Yantra-Textiles/v2/commit/bb6c67560c70f5a8e67832391a42a1aaa93b3f66))

# [6.25.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.24.0...v6.25.0) (2025-11-05)


### Bug Fixes

* **Package:** date-fns ([c56d045](https://github.com/Jaal-Yantra-Textiles/v2/commit/c56d045376eaca039089cf50518300ac0f44a2ec))


### Features

* **Partner:** Now can see the tasks ([6e52ee7](https://github.com/Jaal-Yantra-Textiles/v2/commit/6e52ee7d92c279d93e9112aac10cd24629dd0229))

# [6.24.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.23.0...v6.24.0) (2025-11-05)


### Features

* **INVO:** Inventory order has not edit option ([75d8674](https://github.com/Jaal-Yantra-Textiles/v2/commit/75d8674954980bc6e7241954ef0a7c59f7854695))
* **Designs:** Now,we can de-link the inventory line from the designs ([7b75efd](https://github.com/Jaal-Yantra-Textiles/v2/commit/7b75efd79f7b124ae380647e709ff415daf3444b))

# [6.23.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.22.0...v6.23.0) (2025-10-14)


### Features

* **Notification:** Fixed "order-fulfillment-procured ([2026239](https://github.com/Jaal-Yantra-Textiles/v2/commit/20262397b038e857b13380e9404304b70d38d4b5))

# [6.22.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.21.1...v6.22.0) (2025-10-11)


### Features

* **LLM:** Now, we can generate product description on the fly ([0d8e8ae](https://github.com/Jaal-Yantra-Textiles/v2/commit/0d8e8ae928a48a638e3d3e629113b095496080dc))

## [6.21.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.21.0...v6.21.1) (2025-10-09)


### Performance Improvements

* **Medias:** Fixed the image loading ([6015225](https://github.com/Jaal-Yantra-Textiles/v2/commit/601522506c4e70fc6fe7eff4d372306ca25e35bf))

# [6.21.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.20.6...v6.21.0) (2025-10-09)


### Features

* **Medias:** Now, we can associate existing products view from editor files ([289894b](https://github.com/Jaal-Yantra-Textiles/v2/commit/289894bdd95a8016c35a050da6b01ed895e5f7fe))

## [6.20.6](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.20.5...v6.20.6) (2025-09-25)


### Bug Fixes

* **Person Types:** fixed a small bug for validator in the middlewares ([c88edfc](https://github.com/Jaal-Yantra-Textiles/v2/commit/c88edfc3bb01408dab35a6f60df5e5988efab022))

## [6.20.5](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.20.4...v6.20.5) (2025-09-24)

## [6.20.4](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.20.3...v6.20.4) (2025-09-24)


### Bug Fixes

* **Medias:** Fixed the media low resolution ([1a2263f](https://github.com/Jaal-Yantra-Textiles/v2/commit/1a2263faaa6628bb1b6ca71074fe157684d1b1ce))

## [6.20.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.20.2...v6.20.3) (2025-09-24)

## [6.20.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.20.1...v6.20.2) (2025-09-24)


### Bug Fixes

* **Medias:** Fixed the file upload url thing ([9245c91](https://github.com/Jaal-Yantra-Textiles/v2/commit/9245c916c6a9a7194eb239e560dbd959ca01dd32))

## [6.20.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.20.0...v6.20.1) (2025-09-23)


### Bug Fixes

* **Medias:** Medias upload command selection with delete option ([76d5e05](https://github.com/Jaal-Yantra-Textiles/v2/commit/76d5e059130dd3ba1d91b5852662899893074fa7))

# [6.20.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.19.2...v6.20.0) (2025-09-23)


### Features

* **Products:** People and QR code gen ([975dd5e](https://github.com/Jaal-Yantra-Textiles/v2/commit/975dd5e3b08897a1dc73cc793131a3ca77146458))

## [6.19.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.19.1...v6.19.2) (2025-09-22)

## [6.19.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.19.0...v6.19.1) (2025-09-22)


### Bug Fixes

* **Payment:** Internal payment fix api because of the plural s ([d60d47d](https://github.com/Jaal-Yantra-Textiles/v2/commit/d60d47dd4b09bd050839bb031fc6901d49036310))

# [6.19.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.18.5...v6.19.0) (2025-09-22)


### Bug Fixes

* **Partner:** Fixing the partner type script ([a6e50e3](https://github.com/Jaal-Yantra-Textiles/v2/commit/a6e50e3cdca331d557930d339881d84ad88ec1d8))
* **Inventory:** Orders now reflect the inventory order stock location wise ([a9b276d](https://github.com/Jaal-Yantra-Textiles/v2/commit/a9b276da327a5c746b9778506b0daf664ef46c42))


### Features

* **Partner:** Inventory scope added to the partner focus area ([3a48571](https://github.com/Jaal-Yantra-Textiles/v2/commit/3a48571e53a4358028e82c34b6c323671b84a409))

## [6.18.5](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.18.4...v6.18.5) (2025-09-21)


### Bug Fixes

* **Files:** Upload url downstream s3 fix ([0ea5e72](https://github.com/Jaal-Yantra-Textiles/v2/commit/0ea5e72abfa913a58e2faefd196aff5b9be36fb7))

## [6.18.4](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.18.3...v6.18.4) (2025-09-21)


### Bug Fixes

* **2:** Files ([b5b96b7](https://github.com/Jaal-Yantra-Textiles/v2/commit/b5b96b76742baa7cb6551c19db8964c74d7a07b5))

## [6.18.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.18.2...v6.18.3) (2025-09-21)


### Bug Fixes

* **Partner:** build issue fixed ([035e52a](https://github.com/Jaal-Yantra-Textiles/v2/commit/035e52ab60200ad146867e882c881a902ab5459e))

## [6.18.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.18.1...v6.18.2) (2025-09-21)


### Bug Fixes

* **files:** Upload from partner now supports the S3 streaming ([164ddb4](https://github.com/Jaal-Yantra-Textiles/v2/commit/164ddb4273de54b11b2f9c999b71965eba2a6aa1))

## [6.18.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.18.0...v6.18.1) (2025-09-21)


### Bug Fixes

* **Error:** reporting sentry API ([285e08b](https://github.com/Jaal-Yantra-Textiles/v2/commit/285e08b6ac176b5ff7c401955b90bfd697523b74))

# [6.18.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.17.4...v6.18.0) (2025-09-21)


### Features

* **Instrumentation:** Sentry integration to partner and backend service ([01589fd](https://github.com/Jaal-Yantra-Textiles/v2/commit/01589fdda26efa9c2ad65c5c9dcdd6de9f3d613c))

## [6.17.4](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.17.3...v6.17.4) (2025-09-20)


### Bug Fixes

* **Proxy:** Fixed proxy issues ([f3fec27](https://github.com/Jaal-Yantra-Textiles/v2/commit/f3fec276c24a45fd9b31b9ef72e246ce89db3a59))
* **Proxy:** removed proxy API ([e083099](https://github.com/Jaal-Yantra-Textiles/v2/commit/e08309926d06c6ab3ccc215e916443ababc865d8))

## [6.17.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.17.2...v6.17.3) (2025-09-20)


### Bug Fixes

* **UI:** Partner Dashboard UI ([76745d9](https://github.com/Jaal-Yantra-Textiles/v2/commit/76745d9de7ab6cdcf7acbb0e0fd88c8cedf50c1b))

## [6.17.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.17.1...v6.17.2) (2025-09-19)


### Bug Fixes

* **UI:** Partner UI fixes ([12e0444](https://github.com/Jaal-Yantra-Textiles/v2/commit/12e04442247f97cbf4aa84111944806dbd7f5b8d))

## [6.17.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.17.0...v6.17.1) (2025-09-19)


### Bug Fixes

* **Medias:** Now we can upload media large files ([af95a36](https://github.com/Jaal-Yantra-Textiles/v2/commit/af95a3616d06b99066f0366ff549db326ae42afb))

# [6.17.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.16.0...v6.17.0) (2025-09-19)


### Bug Fixes

* **UI:** Feed channel sending fix ([ec62d01](https://github.com/Jaal-Yantra-Textiles/v2/commit/ec62d01a0a7b3cf68fe538430ee6b9ed681e3f20))


### Features

* **UI:** Partner UI polished ([3ce70c3](https://github.com/Jaal-Yantra-Textiles/v2/commit/3ce70c339948aecc5698e101d95a5375262811f8))

# [6.16.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.15.1...v6.16.0) (2025-09-18)


### Features

* **UI:** Partner UI upgrade ([6bbcab5](https://github.com/Jaal-Yantra-Textiles/v2/commit/6bbcab533a0411da57eda5d790c172a614409532))

## [6.15.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.15.0...v6.15.1) (2025-09-18)


### Bug Fixes

* **UI:** Partner UI fixes ([fbd0275](https://github.com/Jaal-Yantra-Textiles/v2/commit/fbd02754530f7adaed462c4077620467130dce44))

# [6.15.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.14.3...v6.15.0) (2025-09-18)


### Features

* **UI:** Changes in the partner UI ([8e9ab11](https://github.com/Jaal-Yantra-Textiles/v2/commit/8e9ab11cc515bbc11ea5aab7d8dad97c07a3a633))

## [6.14.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.14.2...v6.14.3) (2025-09-18)


### Bug Fixes

* **Workflow:** Fixed the inventory order long term workflow ([343f291](https://github.com/Jaal-Yantra-Textiles/v2/commit/343f2912083ad3a51a0d74ed2a9a2cf38a234d7c))
* **Workflows:** Workflows bug fixes ([ca63ea7](https://github.com/Jaal-Yantra-Textiles/v2/commit/ca63ea7c0ee11c3a685d183ad00e1e9eaf64b728))

## [6.14.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.14.1...v6.14.2) (2025-09-15)


### Bug Fixes

* **INVO:** Inventory order notification fix ([db836c4](https://github.com/Jaal-Yantra-Textiles/v2/commit/db836c4ee01133db577910a17ba347bfbed70bbb))

## [6.14.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.14.0...v6.14.1) (2025-09-15)


### Bug Fixes

* **INVO:** Inventory order workflow fixes ([2b9a29a](https://github.com/Jaal-Yantra-Textiles/v2/commit/2b9a29a997806016e27ee5fce598d46b0d2163bb))

# [6.14.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.13.10...v6.14.0) (2025-09-14)


### Features

* **Editor:** Fixed editor inside the website pages ([963fb01](https://github.com/Jaal-Yantra-Textiles/v2/commit/963fb01758cb330945a8aa0b4f7dd9401d90f69e))

## [6.13.10](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.13.9...v6.13.10) (2025-09-12)

## [6.13.9](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.13.8...v6.13.9) (2025-09-10)


### Bug Fixes

* **product:** Design linking now works with pagination ([27573d1](https://github.com/Jaal-Yantra-Textiles/v2/commit/27573d10cf71d2521ca2257bc8001cea4d9657e6))

## [6.13.8](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.13.7...v6.13.8) (2025-09-09)


### Bug Fixes

* **Media:** fixed the large media upload issue ([e9d9006](https://github.com/Jaal-Yantra-Textiles/v2/commit/e9d9006be88322c420769dd6629c9963a4f2cb77))

## [6.13.7](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.13.6...v6.13.7) (2025-09-09)


### Bug Fixes

* **Design:** Design editor notes section fixed ([4bd274d](https://github.com/Jaal-Yantra-Textiles/v2/commit/4bd274d1ef78e6154b9377df89c5f56f7fed8d2d))

## [6.13.6](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.13.5...v6.13.6) (2025-09-09)


### Bug Fixes

* **Media:** File Upload Console Logs ([e7ea7e9](https://github.com/Jaal-Yantra-Textiles/v2/commit/e7ea7e9a95dcaeb5b2c240b9352c1d899335760d))

## [6.13.5](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.13.4...v6.13.5) (2025-09-09)


### Bug Fixes

* **Medias:** File upload with local storage ([67be6b3](https://github.com/Jaal-Yantra-Textiles/v2/commit/67be6b3239343c16ea91cdc1ffdd18a38ec176d3))
* **Media:** Media page filter boolean fix ([60d5156](https://github.com/Jaal-Yantra-Textiles/v2/commit/60d5156909f0a16229fc90db1779da77e8954b2e))

## [6.13.4](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.13.3...v6.13.4) (2025-09-08)

## [6.13.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.13.2...v6.13.3) (2025-09-08)


### Bug Fixes

* **File Upload:** Fixed large media upload ([e232a1a](https://github.com/Jaal-Yantra-Textiles/v2/commit/e232a1a5f581c8aeda677316aa785af170e1493d))

## [6.13.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.13.1...v6.13.2) (2025-09-07)


### Bug Fixes

* **Password:** Partner password creation takes place in proper hashed format ([044ed7d](https://github.com/Jaal-Yantra-Textiles/v2/commit/044ed7d484bd6d2be1302271dff6b3cb7f201bbd))

## [6.13.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.13.0...v6.13.1) (2025-08-29)


### Bug Fixes

* **Design:** Partner design workflow issues ([abee222](https://github.com/Jaal-Yantra-Textiles/v2/commit/abee2222b3ee450d47fd31ca0166e88ea6687c7c))

# [6.13.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.12.0...v6.13.0) (2025-08-29)


### Features

* **Social:** Now, we can publish facebook and instagram posts directly from the suite ([8f19c03](https://github.com/Jaal-Yantra-Textiles/v2/commit/8f19c034f00f290bdf89e44301e43efc9f91d8ba))

# [6.12.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.11.0...v6.12.0) (2025-08-26)


### Features

* **Partner:** Scoping for verifying and redoing implemented ([956cf64](https://github.com/Jaal-Yantra-Textiles/v2/commit/956cf6472c89c27cd0162ce4f3cf9556397cbc2b))

# [6.11.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.10.0...v6.11.0) (2025-08-25)


### Features

* **Partner:** Api now supports the redo operation ([99d96d6](https://github.com/Jaal-Yantra-Textiles/v2/commit/99d96d65c076ee7911f7972dfc183b4e13815fde))
* **Partner:** Fixed adding new designs ([61a79d8](https://github.com/Jaal-Yantra-Textiles/v2/commit/61a79d80b893db45e40a04e398e65937791524d4))

# [6.10.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.9.0...v6.10.0) (2025-08-23)


### Features

* **Partner:** API that can create partner by sending them an email ([2a3efdb](https://github.com/Jaal-Yantra-Textiles/v2/commit/2a3efdb508ce8bf03237fac9825fa450630c2b27))

# [6.9.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.8.0...v6.9.0) (2025-08-23)


### Features

* **Payment:** Payments can be marked as complete ([fd31eab](https://github.com/Jaal-Yantra-Textiles/v2/commit/fd31eabcb1431163dcc4f72d36d4bfba4fa6863f))

# [6.8.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.7.1...v6.8.0) (2025-08-23)


### Features

* **Partner:** Partners can now start a store and add products ([4cb4db1](https://github.com/Jaal-Yantra-Textiles/v2/commit/4cb4db1a88231f6d59ef00c74b2c50e730d8a4d4))

## [6.7.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.7.0...v6.7.1) (2025-08-22)


### Bug Fixes

* **Partner API:** Partner API Single Get ([d3aee81](https://github.com/Jaal-Yantra-Textiles/v2/commit/d3aee8125fb26d5a5587ce3ed3e3edcc51a45c49))

# [6.7.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.6.7...v6.7.0) (2025-08-21)


### Bug Fixes

* **Partner:** Payment methods and some logs ([b48b502](https://github.com/Jaal-Yantra-Textiles/v2/commit/b48b5020735fb6b282b00ac23784d090f41339ab))


### Features

* **Partners:** can be now assigned succesfully ([a15d98e](https://github.com/Jaal-Yantra-Textiles/v2/commit/a15d98ef4a7aaa2d1f0ebceace708b7f628c8efc))

## [6.6.7](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.6.6...v6.6.7) (2025-08-21)


### Bug Fixes

* **Partner:** Payment for partner is now showing ([6c60b90](https://github.com/Jaal-Yantra-Textiles/v2/commit/6c60b906385e1617bcffbc930ddab73e05fbf92d))

## [6.6.6](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.6.5...v6.6.6) (2025-08-21)


### Bug Fixes

* **Partner:** API endpoint issue resolvied ([bf5b735](https://github.com/Jaal-Yantra-Textiles/v2/commit/bf5b735fd2da7660fbdd0c1edb51b1f5e1f638fb))

## [6.6.5](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.6.4...v6.6.5) (2025-08-21)


### Bug Fixes

* **Partner:** Fixed partner decimal values ([e5acfa1](https://github.com/Jaal-Yantra-Textiles/v2/commit/e5acfa1d15af3d69c311cda4fc6e401ff9e599fb))
* **Partner:** Partner API not getting assigned ([2a514d9](https://github.com/Jaal-Yantra-Textiles/v2/commit/2a514d96fb5b2346ca0d0336dddaa54487326802))
* **Partner:** Removed unused code stub ([fd6816e](https://github.com/Jaal-Yantra-Textiles/v2/commit/fd6816e6cc4d82b6bdb64d5258c23ac2178eb31b))

## [6.6.4](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.6.3...v6.6.4) (2025-08-21)

## [6.6.3](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.6.2...v6.6.3) (2025-08-21)

## [6.6.2](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.6.1...v6.6.2) (2025-08-21)

## [6.6.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.6.0...v6.6.1) (2025-08-20)


### Bug Fixes

* **INVO:** Inventory Order image extraction bug fix ([d07beb4](https://github.com/Jaal-Yantra-Textiles/v2/commit/d07beb4ef5a3a61270b5eee1627687dbe82a6631))

# [6.6.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.5.0...v6.6.0) (2025-08-20)


### Features

* **Media:** UI changes to use the progress indicator ([a5f7698](https://github.com/Jaal-Yantra-Textiles/v2/commit/a5f7698fff8b3cf492f4c540214edd97d3a9ac5b))

# [6.5.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.4.0...v6.5.0) (2025-08-20)


### Features

* **Partner:** Design Provider Added in Partner Scope ([da3c9dd](https://github.com/Jaal-Yantra-Textiles/v2/commit/da3c9ddee0be66b06e8942838f0c4b0b3a95005b))
* **Designs:** Partner Workflow With Redo Option ([f42eebc](https://github.com/Jaal-Yantra-Textiles/v2/commit/f42eebc66a9adeefcd45d68e1d1cdf1b18c94083))

# [6.4.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.3.0...v6.4.0) (2025-08-20)


### Features

* **OpenAPI:** API's working with different llms to work with ([bd51bf4](https://github.com/Jaal-Yantra-Textiles/v2/commit/bd51bf4999725de4f1ea1351e264cc0f7dc1ba5a))

# [6.3.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.2.1...v6.3.0) (2025-08-11)


### Features

* **Payments:** Internal Payment and Methods ([b180c64](https://github.com/Jaal-Yantra-Textiles/v2/commit/b180c6466b4167b09bd6b94fda82b69ed6b666ef))

## [6.2.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.2.0...v6.2.1) (2025-08-10)

# [6.2.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.1.0...v6.2.0) (2025-08-10)


### Features

* Partner UI and Inventory Order Partial Testing ([a0d4938](https://github.com/Jaal-Yantra-Textiles/v2/commit/a0d49385a2f546fd7e520350ed99f57a267cf82d))

# [6.1.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.0.1...v6.1.0) (2025-08-07)


### Bug Fixes

* **Build:** Added ts no check for now ([e8ec4e1](https://github.com/Jaal-Yantra-Textiles/v2/commit/e8ec4e1adf3110ca4e65d4f7bcbbfd5d61feccad))
* **Agreement:** API returning data with handlebars ([82467aa](https://github.com/Jaal-Yantra-Textiles/v2/commit/82467aaf7370c8acdf328f1a48d6838e9d1d31e4))
* **Email:** Email templates bug fix ([b60586e](https://github.com/Jaal-Yantra-Textiles/v2/commit/b60586ef880de8f2b1b9d98640e83b7b88c8e73e))
* **Medusa Config:** Fixed the medusa config ([2c8d764](https://github.com/Jaal-Yantra-Textiles/v2/commit/2c8d764abe5adfa7f7c7817c83fb6879f2ff7023))
* **UI:** giving me crap vibes ([585c2e7](https://github.com/Jaal-Yantra-Textiles/v2/commit/585c2e77949f263041ca8347737bc7191f80319a))
* **Meta Fix:** Import meta thingy caused a severe headache now resolved. Always remember that the front end code should not reach inside backend at all ([16f7b3d](https://github.com/Jaal-Yantra-Textiles/v2/commit/16f7b3ded2bf26abed101d87c3d4f3f8350dd55d))
* **Person:** Person test api bug fix ([21c752f](https://github.com/Jaal-Yantra-Textiles/v2/commit/21c752fb0608e3a3d1a4dac23be95e14cd7e0d02))
* Rollup file import ([f1dc8aa](https://github.com/Jaal-Yantra-Textiles/v2/commit/f1dc8aa1aa8bdf6a15b83dbcdee7a10d5456b410))
* SDK was imported inside the editor directl ([a36ca35](https://github.com/Jaal-Yantra-Textiles/v2/commit/a36ca354a4c94dec72826b7dde7df5193c268f2a))
* **User:** Suspension and Unsuspension feature added ([fce3375](https://github.com/Jaal-Yantra-Textiles/v2/commit/fce337589b4cf41b58b83abbde1bab6368cdcbe6))


### Features

* **Modules:** Agreements,Email Templates ([132b643](https://github.com/Jaal-Yantra-Textiles/v2/commit/132b64365b086c4ca76ac48160ab85358a5d9df6))
* Create Inventory Order Line ([b6762a7](https://github.com/Jaal-Yantra-Textiles/v2/commit/b6762a75e6e79c2a831dba8aeb4f473381f07ef9))
* **Data Grid:** Data grid inside the order inventory lines ([e0ce77f](https://github.com/Jaal-Yantra-Textiles/v2/commit/e0ce77f87e9922686e8a3ae529885ea1c1d8f0f3))
* **UI:** Designs can be linked to products using the widgets ([49c98a2](https://github.com/Jaal-Yantra-Textiles/v2/commit/49c98a2116b5538b8cea36a9d615bb1fae055623))
* **Products:** Designs can be linked to the products now and can be probably fetched to stores to behind the scenes ([86b3d48](https://github.com/Jaal-Yantra-Textiles/v2/commit/86b3d482be3be9d99229ae3979b6684624a8c26a))
* **INVO:** Enter the new phase of inventory order where inventory can be assigned to the partner and can be started, completed ([811e9c4](https://github.com/Jaal-Yantra-Textiles/v2/commit/811e9c45002ab88fabe555658340d6354403be26))
* **INVO:** Inventory Orde Lines Uses the data grid ([c557127](https://github.com/Jaal-Yantra-Textiles/v2/commit/c557127305d5723085e7b4c3dad20e1edef05be6))
* **INVO:** Inventory orders can now be tracked using tasks modules ([c6ef4b7](https://github.com/Jaal-Yantra-Textiles/v2/commit/c6ef4b79f6d1d75e3accf12af85852dde07cd8f0))
* **Media:** Media where we can store photos and everything else and track them ([c087b84](https://github.com/Jaal-Yantra-Textiles/v2/commit/c087b840f97c148800ec489da8f33f76b36522cc))
* **Persons:** Payment for people involved now can be traced ([e9a862c](https://github.com/Jaal-Yantra-Textiles/v2/commit/e9a862c652b18060d139ef42199535f67cf1b747))
* **Agreement:** Person can now send multi signed agreements ([2d61d31](https://github.com/Jaal-Yantra-Textiles/v2/commit/2d61d31e32909cf116384724aa99e9cd8bb6f825))
* **Agreements:** Send agreements and track them using the person API ([6bcee62](https://github.com/Jaal-Yantra-Textiles/v2/commit/6bcee621593a9c17582a6361ee2a00aae93e8250))
* **Shared Test Setup:** Shared setup test implemented ([136616c](https://github.com/Jaal-Yantra-Textiles/v2/commit/136616c5897df5ecc7240eee9356e471dcf9f979))


### Reverts

* **Stripe Dev Settings:** Reversed stripe dev settings ([c061ebd](https://github.com/Jaal-Yantra-Textiles/v2/commit/c061ebdac91a4f41ddf4813a1834db4537d11e52))

## [6.0.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v6.0.0...v6.0.1) (2025-07-18)

# [6.0.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v5.9.0...v6.0.0) (2025-07-18)


### Bug Fixes

* **Tiptap to HTML:** Convering Tiptap to HTML ([8f4280d](https://github.com/Jaal-Yantra-Textiles/v2/commit/8f4280db497a2cb60ac7fd14654b2da8d1fb39c1))
* **Editor Files:** Files S3 List Complete Fix ([62a8e5d](https://github.com/Jaal-Yantra-Textiles/v2/commit/62a8e5d3f065d91fe359820ab874a28d1e3234ae))
* Fixed all the stupid things that I did ([609e6c9](https://github.com/Jaal-Yantra-Textiles/v2/commit/609e6c9a36e856765c08c7345c74a86587ab8d9e))
* **Mastra:** Fixed no type script check added ([4171e71](https://github.com/Jaal-Yantra-Textiles/v2/commit/4171e71d0a405cce3655d6eb36d00ff1e2722103))
* **Package:** Fixed node js ([85a4195](https://github.com/Jaal-Yantra-Textiles/v2/commit/85a4195f9b6bb13e7b4024e08f993490be41ae45))
* **Package:** fixed pacakage version ([c91e33b](https://github.com/Jaal-Yantra-Textiles/v2/commit/c91e33b8533c4afff7568fbc88a79888c47c130b))
* **Package:** Fixed packages ([38262f7](https://github.com/Jaal-Yantra-Textiles/v2/commit/38262f7aaab7fb548a7219172be6fef78cf014dd))
* **Services:** Fixed the Build Error where the service types were not defined ([aa50e46](https://github.com/Jaal-Yantra-Textiles/v2/commit/aa50e469c9ae1dd9b94ab071abe3f9fe09ffbd8e))
* **Raw Material, Media Upload , Inventory Orders, Dynamic form bug:** Fixed the inventory orders, media upload on the raw material form, dynamic form bug fix ([c9ca6d5](https://github.com/Jaal-Yantra-Textiles/v2/commit/c9ca6d5ab574818761d4eb460aaa4472981cdec1))
* **Partner:** Fixed the package files ([7497d1d](https://github.com/Jaal-Yantra-Textiles/v2/commit/7497d1dd0339cf44496267c77ac7f6f39a561c55))
* **Package:** fixed the package version for the node ([d34bafa](https://github.com/Jaal-Yantra-Textiles/v2/commit/d34bafac77ee7f4f8e4e09812fa3eca656e3dc74))
* Fixed the package.json ([f2aebb1](https://github.com/Jaal-Yantra-Textiles/v2/commit/f2aebb1b347321886990c7630456e1ff1ee08dcf))
* **Editor Files:** Fixed the prefix on listing of all the files ([8cd7aec](https://github.com/Jaal-Yantra-Textiles/v2/commit/8cd7aec852bdc31fa02c7cd5e5951b3a4f252016))
* **Editor files:** Fixed the prefix ([75fe722](https://github.com/Jaal-Yantra-Textiles/v2/commit/75fe722c48d68969fd111bf4e91a3019d85ed563))
* **S3:** Fixed the S3 Listing feature ([9f2e750](https://github.com/Jaal-Yantra-Textiles/v2/commit/9f2e750dd31be9f1f1d69a20429335d2e7378f15))
* general file cleanup ([8fbc007](https://github.com/Jaal-Yantra-Textiles/v2/commit/8fbc0072fbf2d72df952718a8ea32988339b3b70))
* **Git:** Git messed up everything since we didnt pull before ([13a357c](https://github.com/Jaal-Yantra-Textiles/v2/commit/13a357cd8789120427a2e2ef1f587bf83afe8ddb))
* **GIT:** git pull conflict fix ([b76daf1](https://github.com/Jaal-Yantra-Textiles/v2/commit/b76daf10c49ae6639f184a2f819516b18d3837ee))
* **Editor Files:** List all files was throwing an error on the specified key does not exist ([6359053](https://github.com/Jaal-Yantra-Textiles/v2/commit/63590535ab8c066f9f3d599c494bbf40763b26cf))
* **Migration:** Migration script failing on production fixed a patch for Migration20250417085315 ([eb81ed0](https://github.com/Jaal-Yantra-Textiles/v2/commit/eb81ed0dcc176b90f1da16d4adb31d27470bd89e))
* **Migration:** Migration script fix inside the social post ([bfdcc76](https://github.com/Jaal-Yantra-Textiles/v2/commit/bfdcc76e6d202e425cd7917a0bee54ea66488906))
* **Design Moodboard:** Moodboard on save ([b949df8](https://github.com/Jaal-Yantra-Textiles/v2/commit/b949df82418705fe0224e79d5f29032b99bfbfe4))
* **UI,API:** Moodboard save, create manual design ([3b7c18f](https://github.com/Jaal-Yantra-Textiles/v2/commit/3b7c18f335db5be3d851fc1e70a28c9412cd7d2a))
* **package:** Package fix for the vite ([01fce7f](https://github.com/Jaal-Yantra-Textiles/v2/commit/01fce7f32d6fa6b696f7d6a4001b91a38f4143e9))
* **Persons Import:** PI , feature with other data model types ([b608cac](https://github.com/Jaal-Yantra-Textiles/v2/commit/b608cac19f882f4eeade3835caeabcae8f00a5e7))
* Removing DS_store ([f8cea0a](https://github.com/Jaal-Yantra-Textiles/v2/commit/f8cea0aeabad38f760dfeda01f01413a961e4cd7))
* **WEB:** RouteFocusModal top level missing on top of the editwebsite modal ([9098afa](https://github.com/Jaal-Yantra-Textiles/v2/commit/9098afa043cb4da82204cb601c48e8e9e51d7068))
* **Modules:** Social and Social Providers Modules Resolution Fixed ([616c9e2](https://github.com/Jaal-Yantra-Textiles/v2/commit/616c9e246a69c7cbf51c2f16fbaf863a167a9f68))
* **WEB:** The blog had some issue when rendering on the condtion ([00d44a9](https://github.com/Jaal-Yantra-Textiles/v2/commit/00d44a95bcb621d017f024b32699f71cd8a39621))
* **AUTH:** user suspension logic check ([2a9728f](https://github.com/Jaal-Yantra-Textiles/v2/commit/2a9728f9f10279affa8383d881516102883bf636))
* **WEB:** Workflow execution takes behind the scenes now ([de255d1](https://github.com/Jaal-Yantra-Textiles/v2/commit/de255d1fc450638002eb4a08b4dd9df47a913eff))


### Features

* **Social:** Capability to generate post and publish them on the social medias like x, facebook and etc ([fead8b1](https://github.com/Jaal-Yantra-Textiles/v2/commit/fead8b1b747bd936fa1722ed68cfc38b003b2533))
* **API:** Category API route for content ([37a8c8a](https://github.com/Jaal-Yantra-Textiles/v2/commit/37a8c8a3985c12320034c6522e32496928f4beaa))
* Design Canvas and Task from Templates Feature ([d601ba4](https://github.com/Jaal-Yantra-Textiles/v2/commit/d601ba4fc3e7e5b62019b33ecadbf8717457adcd))
* **SCRIPT:** Fixed the script to generate Modules, Models, Workflows, API, and tests also. ([727e7ae](https://github.com/Jaal-Yantra-Textiles/v2/commit/727e7ae53ef74edb883e23bc5f5c48eb5f7cf12e))
* Inventory Order Scope for Warehouse ([1dca91f](https://github.com/Jaal-Yantra-Textiles/v2/commit/1dca91f94a125a4ae985d3150e27ac7eadc424bd))
* **INO:** Inventory orders can now handle the sample orders ([a95bda0](https://github.com/Jaal-Yantra-Textiles/v2/commit/a95bda0523fc3ad933db94a00c0118c62f88238f))
* **INVO:** Inventory Orders has now tasks that outline the status on the inventory orders ([ff25d80](https://github.com/Jaal-Yantra-Textiles/v2/commit/ff25d80636bb2adf8b4c4c99cc6bcbdad90499f2))
* **FILE:** List all files directly through S3 alongside the file through an API ([e741282](https://github.com/Jaal-Yantra-Textiles/v2/commit/e741282746b6cef88251489a8aac4a412070ca1c))
* **Email Test:** Now, you can test email a single person to check if the email will go right or not ([0bc5223](https://github.com/Jaal-Yantra-Textiles/v2/commit/0bc5223ae28b13f40ff3053eeda9b079a5f9bca4))
* **Send to Subscriber:** Now,we can send emails to subscriber ([296b78e](https://github.com/Jaal-Yantra-Textiles/v2/commit/296b78ee0ab0bea3d48d82a79024510832c141f6))
* **Partner:** Partner UI added horray ([4573889](https://github.com/Jaal-Yantra-Textiles/v2/commit/4573889487de6c570570f1de3561bd47817b1bc3))
* **PP:** Public Persons API ([b002a0d](https://github.com/Jaal-Yantra-Textiles/v2/commit/b002a0d6fe0c426c203cc29497f6db525c7f4bf6))
* **SCRIPT:** Script that can generate models, workflow, API and modules are in place. ([b0fb1bb](https://github.com/Jaal-Yantra-Textiles/v2/commit/b0fb1bbc3c18d2259b8fb4237a73091118be2fcf))
* **Email:** Send Email to Single Subscriber before sending to all ([20f7cb3](https://github.com/Jaal-Yantra-Textiles/v2/commit/20f7cb3d2ad8a06cfde172b29bcbfef98e9283f3))
* **Map:** Showing people with geocoding on the map view ([e5355b7](https://github.com/Jaal-Yantra-Textiles/v2/commit/e5355b7e31cc0d0e7fb1d74d4d1c4badf620ef29))
* **Payment:** Stripe Payment Update ([a2840ea](https://github.com/Jaal-Yantra-Textiles/v2/commit/a2840ea2f8679abd0295cf827074d7813ad8ece5))
* **Task templates:** Task templates in design section ([541b800](https://github.com/Jaal-Yantra-Textiles/v2/commit/541b800f3fcf6904d26b4c1dfa93cb77a824c8b7))
* **TE:** Texteditor can now make calls and provide input from the API such as how many number of persons do we have and etc. ([2645929](https://github.com/Jaal-Yantra-Textiles/v2/commit/26459299280685ab8554cd60d34e4e6127fe0888))
* **SCRIPT:** The script lets us generate modules and models on the fly you can now issue an command such as npx medusa exec ./src/scripts/create-module.ts socials, or npx ts-node src/scripts/generate-model.ts socials sma platform:string access_token:string ([6591ab0](https://github.com/Jaal-Yantra-Textiles/v2/commit/6591ab085745cc89ed400bc71b12569c345427e6))
* **Social:** We have fully integrated the twitter OAUTH using the social providers ([7393da9](https://github.com/Jaal-Yantra-Textiles/v2/commit/7393da99092e6300b5b95ca27a85733b315c7b08))
* **Person:** Web api for publically loading the weavers and people ([340d018](https://github.com/Jaal-Yantra-Textiles/v2/commit/340d01823e947c5107b85642bd171c8fbd6ea812))


### Performance Improvements

* **Build:** performance on build ([346eb02](https://github.com/Jaal-Yantra-Textiles/v2/commit/346eb02462e6ea8ac3ff163abe58a23914e2e541))
* Performance upgrade on UI and API ([15c7241](https://github.com/Jaal-Yantra-Textiles/v2/commit/15c724157ebcac5b3ee6a715928c0aa8c061d777))


### Tests

* **Test:** Fixed the testing issues finally ([8c48266](https://github.com/Jaal-Yantra-Textiles/v2/commit/8c48266a01e2a798b626b8d36f1eaff5efffa263))


### BREAKING CHANGES

* **Test:** None
* **Social:**

# [5.8.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v5.7.0...v5.8.0) (2025-06-16)


### Bug Fixes

* **WEB:** RouteFocusModal top level missing on top of the editwebsite modal ([1d11ada](https://github.com/Jaal-Yantra-Textiles/v2/commit/1d11adad4f2b674bb469af9d8d76a47e2942885c))


### Features

* **SCRIPT:** Fixed the script to generate Modules, Models, Workflows, API, and tests also. ([08e1099](https://github.com/Jaal-Yantra-Textiles/v2/commit/08e1099e6a0e3d5853a662c0981b58b944ec1f30))

# [5.7.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v5.6.1...v5.7.0) (2025-06-14)


### Features

* **FILE:** List all files directly through S3 alongside the file through an API ([17e6217](https://github.com/Jaal-Yantra-Textiles/v2/commit/17e6217bc1d6de0a920cd61d85b62d9c6fe5e4ce))
* **SCRIPT:** Script that can generate models, workflow, API and modules are in place. ([96f0826](https://github.com/Jaal-Yantra-Textiles/v2/commit/96f082608f24b4022caba4915bb4bede75ddd2c8))
* **TE:** Texteditor can now make calls and provide input from the API such as how many number of persons do we have and etc. ([19ce675](https://github.com/Jaal-Yantra-Textiles/v2/commit/19ce6756a25e51a8089625534b3ff17925fa0436))
* **SCRIPT:** The script lets us generate modules and models on the fly you can now issue an command such as npx medusa exec ./src/scripts/create-module.ts socials, or npx ts-node src/scripts/generate-model.ts socials sma platform:string access_token:string ([a492ef0](https://github.com/Jaal-Yantra-Textiles/v2/commit/a492ef0967dc462cb03f82daf924b896576751ef))

## [5.6.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v5.6.0...v5.6.1) (2025-06-13)


### Bug Fixes

* **WEB:** The blog had some issue when rendering on the condtion ([4491fda](https://github.com/Jaal-Yantra-Textiles/v2/commit/4491fdac1ca6d80a023bef4395dd9c5f0d3f6e4b))

# [5.6.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v5.5.1...v5.6.0) (2025-06-13)


### Features

* **API:** Category API route for content ([4d2311e](https://github.com/Jaal-Yantra-Textiles/v2/commit/4d2311e646fb64499892ae0e77a872b9839298be))
* **INO:** Inventory orders can now handle the sample orders ([a0401bf](https://github.com/Jaal-Yantra-Textiles/v2/commit/a0401bf8c93ca633854d80e6c9ae800f55945e76))

## [5.5.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v5.5.0...v5.5.1) (2025-06-07)


### Bug Fixes

* **Tiptap to HTML:** Convering Tiptap to HTML ([e62fdd9](https://github.com/Jaal-Yantra-Textiles/v2/commit/e62fdd9a371ebc1048ea2fd96fe7329c2191a89f))

# [5.5.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v5.4.0...v5.5.0) (2025-06-07)


### Bug Fixes

* **Services:** Fixed the Build Error where the service types were not defined ([5818523](https://github.com/Jaal-Yantra-Textiles/v2/commit/58185238e3dd6ae53e9c050e5bb0c8a66d23b149))
* **Design Moodboard:** Moodboard on save ([e1093da](https://github.com/Jaal-Yantra-Textiles/v2/commit/e1093daebc2b97671fc9e2e4c7b8762cba619b15))


### Features

* **Email Test:** Now, you can test email a single person to check if the email will go right or not ([dbfa118](https://github.com/Jaal-Yantra-Textiles/v2/commit/dbfa1181015250ecbbd0cd2d8098cc44648fda05))
* **Email:** Send Email to Single Subscriber before sending to all ([9a8077d](https://github.com/Jaal-Yantra-Textiles/v2/commit/9a8077df694246697f1660e3f55fc8ca63e77933))

# [5.4.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v5.3.1...v5.4.0) (2025-05-11)


### Features

* **Send to Subscriber:** Now,we can send emails to subscriber ([d615a16](https://github.com/Jaal-Yantra-Textiles/v2/commit/d615a1680adf69705c5a49aeef1f22b7b9d772ee))

## [5.3.1](https://github.com/Jaal-Yantra-Textiles/v2/compare/v5.3.0...v5.3.1) (2025-05-10)


### Performance Improvements

* **Build:** performance on build ([fbc2efe](https://github.com/Jaal-Yantra-Textiles/v2/commit/fbc2efec3578b90398a0a05dc8a539ae70ed8384))

# [5.3.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v5.2.0...v5.3.0) (2025-05-09)


### Bug Fixes

* **Migration:** Migration script failing on production fixed a patch for Migration20250417085315 ([08d6d07](https://github.com/Jaal-Yantra-Textiles/v2/commit/08d6d0740e31c8fcab36fafe79cba40906210923))
* **UI,API:** Moodboard save, create manual design ([7bd33e4](https://github.com/Jaal-Yantra-Textiles/v2/commit/7bd33e4dc59d032d1d1f5b47d3e6fb0d0fec745a))
* **Persons Import:** PI , feature with other data model types ([9eef1bf](https://github.com/Jaal-Yantra-Textiles/v2/commit/9eef1bf1bdb1cd504f3f55e802cb0fdc540961b5))


### Features

* Design Canvas and Task from Templates Feature ([30dd72e](https://github.com/Jaal-Yantra-Textiles/v2/commit/30dd72e0e6704dce0b2b5f85378613eea4839a5e))
* Inventory Order Scope for Warehouse ([df4523b](https://github.com/Jaal-Yantra-Textiles/v2/commit/df4523b3efb2717aeb4e778a1f6c1dc6b358b4ec))
* **Task templates:** Task templates in design section ([b79c9b5](https://github.com/Jaal-Yantra-Textiles/v2/commit/b79c9b55c389e0c9b1ec3e4815eb18a06e14d8e9))


### Performance Improvements

* Performance upgrade on UI and API ([993d387](https://github.com/Jaal-Yantra-Textiles/v2/commit/993d387206cc50e625ec7176dc23e3bec3f85c3c))

# [5.2.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v5.1.0...v5.2.0) (2025-04-17)


### Bug Fixes

* Fixed API , UI changes, website related updates, blog ([dac76c7](https://github.com/Jaal-Yantra-Textiles/v2/commit/dac76c7e7d96e8888ad84674293a5852d2bce5ca))
* Fixed the Inventory Service Issue ([727333f](https://github.com/Jaal-Yantra-Textiles/v2/commit/727333f390988d414740a298663571214248020d))


### Features

* **Inventory Orders API:** I have added an API that can record inventory orders using order lines and inventory per line tracking ([887a118](https://github.com/Jaal-Yantra-Textiles/v2/commit/887a11804d0ba971278627a7ace202a870e8256c))
* **Rich Text Editor, Inventory Orders, Inventory Lines:** We have added a functionality for the Inventory Lines and Orders and Improved the Rich Text Editor ([db39d38](https://github.com/Jaal-Yantra-Textiles/v2/commit/db39d38130438e02f0a93e66efeae506ef43b1e4))

# [5.1.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v5.0.0...v5.1.0) (2025-03-22)


### Features

* Import Person Module, we can import using the csv ([e41f085](https://github.com/Jaal-Yantra-Textiles/v2/commit/e41f08593fe3578942f954231886d80d0e5061a0))
* New organised person layout with all the details ([4898e74](https://github.com/Jaal-Yantra-Textiles/v2/commit/4898e74f4fb051fe6a4928a746acb159cff7681c))

# [5.0.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v4.0.0...v5.0.0) (2025-03-18)


### Bug Fixes

* **Raw Material Category:** Adding raw material category API other things ([d51c22d](https://github.com/Jaal-Yantra-Textiles/v2/commit/d51c22dfe77b871de179893245362b9f1b574e8a))
* Fixed PersonTable, Fixed failing test, introduced new edit methods ([3dd6d7a](https://github.com/Jaal-Yantra-Textiles/v2/commit/3dd6d7a41666547aa7ce4413cec78396f1d3b619))
* Fixed the Type Not Matching Issue on Build ([81a4fbb](https://github.com/Jaal-Yantra-Textiles/v2/commit/81a4fbbe9db707c1da3af7f1d4a8eb222df8953d))
* There was localhost set for the SDK now setting to use for the staging server ([f5d51c8](https://github.com/Jaal-Yantra-Textiles/v2/commit/f5d51c8b2b5b260e4308913408097e0b59b80b0d))


### Continuous Integration

* Fixed Deployment Issue by adding medusa build ([77a5771](https://github.com/Jaal-Yantra-Textiles/v2/commit/77a5771e2226c8a42ee8ae251a46bf1d0c45f6a6))
* Fixed the entire method for deploying the service ([f9984bd](https://github.com/Jaal-Yantra-Textiles/v2/commit/f9984bd58c89ece3bb401c0883367d938bd3e18f))


### Features

* **Design Tool:** Added the Mood Board UI and Notes Taking Section ([c04accd](https://github.com/Jaal-Yantra-Textiles/v2/commit/c04accd1d57eabf2a4236a9541ab57ab469beccc))
* **AI Domain Enhancer:** Additional AI domain Enhancer ([4d0544c](https://github.com/Jaal-Yantra-Textiles/v2/commit/4d0544c280844755e971d66a8f2adf7897bd6254))
* New Person Layout ([1d3a075](https://github.com/Jaal-Yantra-Textiles/v2/commit/1d3a075187cbec7da9a767d294026e0ba6590b7b))


### BREAKING CHANGES

* 
*

# [4.0.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v3.0.0...v4.0.0) (2025-03-06)


### Bug Fixes

* Fixed the task template category onSelect , design page table update ([92a1167](https://github.com/Jaal-Yantra-Textiles/v2/commit/92a116758b32ba97c130fc038b00045fe51c4cf7))


### Continuous Integration

* Fixed the ci node version issue ([893c5da](https://github.com/Jaal-Yantra-Textiles/v2/commit/893c5da009e8dc6910f095eb6a8832ec07862104))


### Features

* **design:** design media file upload feature ([d3e4119](https://github.com/Jaal-Yantra-Textiles/v2/commit/d3e4119a9351b4783f722f2fe0b967190a1845bb))
* Media support for the designs enabled ([4292926](https://github.com/Jaal-Yantra-Textiles/v2/commit/42929265165f2ff8d8511fdb2067baa408f95963))


### BREAKING CHANGES

*

# [3.0.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v2.0.0...v3.0.0) (2025-03-03)


### Bug Fixes

* **Fixed Design Page:** Design page now show the all the data required for displaying ([d5b8ddb](https://github.com/Jaal-Yantra-Textiles/v2/commit/d5b8ddb6b33f44bf0136d0020dea41b68ebe6a10))
* **Raw Material UI:** Fixed raw material UI and type issues ([8f44ab6](https://github.com/Jaal-Yantra-Textiles/v2/commit/8f44ab6750859915fb8f05f4dd84bc2b5be5a7e1))
* Middleware, UI Fix, Edit For Page , Workflow Fixes ([39c58c2](https://github.com/Jaal-Yantra-Textiles/v2/commit/39c58c293f56b225bb2b8a829c89b78033209221))
* **test user random:** Now we have randomly generated user for tests with unique emails ([7581cf0](https://github.com/Jaal-Yantra-Textiles/v2/commit/7581cf09b06bc33af5f6a8673d86b850727aec5d))


### Features

* **Add inventory from the design now:** Add inventory from the design now ([307fc71](https://github.com/Jaal-Yantra-Textiles/v2/commit/307fc71c37dd0c62549d4b6fda915cde2ab91938))
* **2:** Jyt-AI for automating basic stuff choosing the Mastra.AI for all that relying on the OPEN AI for now ([b564de7](https://github.com/Jaal-Yantra-Textiles/v2/commit/b564de71ca4ad044d5e3270d2b4fc6c180358bd0))


### Tests

* **API tests:** API tests for the Inventory Linking Full Coverage done. ([feb406d](https://github.com/Jaal-Yantra-Textiles/v2/commit/feb406dc1504df08a752a15d499827dd41cf9706))


### BREAKING CHANGES

* **API tests:** API inventory

# [2.0.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v1.2.0...v2.0.0) (2025-02-16)


### Bug Fixes

* **Fixed Run Task Assignment with CI build upgrade to yarn:** Run Task Assignments with CI adopting to use the yarn feature instead of npm ([a092f82](https://github.com/Jaal-Yantra-Textiles/v2/commit/a092f824947259ea4fc61ea4c68ccad6bf9a7237))


### Features

* **Blog and Pages For Website Support:** I have added blog and custom JSON support for the blocks, now next is to add AI support on the UI to generate the blocks automatically ([35e44bd](https://github.com/Jaal-Yantra-Textiles/v2/commit/35e44bd48584f5998e071a9da3832133de44d3ea))
* **Pages and Blogs Data Table Feature:** Working on fixing the UI in websites with pages and blogs section ([8740ad6](https://github.com/Jaal-Yantra-Textiles/v2/commit/8740ad61153adbb0338cf138888ce3baf8bb4c0e))


### Tests

* Adding the test on the website public API ([1d0da0d](https://github.com/Jaal-Yantra-Textiles/v2/commit/1d0da0d87a5b71ccb4cffdeaad787526048d26b1))
* Fixed the API middleware condition for 400 and 404 ([1dd2976](https://github.com/Jaal-Yantra-Textiles/v2/commit/1dd2976776bce883fca3b64a15e925cc18afee22))


### BREAKING CHANGES

* Created new API website/domain/page
* API now returns the error and issues if validator error occurs
* **Blog and Pages For Website Support:** Upgrade to the medusa 2.5.0 so perform the migration
* **Fixed Run Task Assignment with CI build upgrade to yarn:**

# [1.2.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v1.1.0...v1.2.0) (2025-02-05)


### Features

* **test, fix:** Tasks can be claimed and finished through partners , next step web blocks and deployment ([b7f7bf1](https://github.com/Jaal-Yantra-Textiles/v2/commit/b7f7bf1ffd5014c2836c6f9dab3960a5c0fd0fdc))

# [1.1.0](https://github.com/Jaal-Yantra-Textiles/v2/compare/v1.0.0...v1.1.0) (2025-02-04)


### Bug Fixes

* design ui with hooks and tasks linking showing up in json ([afa877f](https://github.com/Jaal-Yantra-Textiles/v2/commit/afa877f7da78b558fd4947613f69cc8310add3ef))
* **Fixed the jest.timeout in one of the tests:** Fixing the jest time out is important for all the tests ([3c79953](https://github.com/Jaal-Yantra-Textiles/v2/commit/3c79953c9ab56f5619bd153cc20b288b95063919))


### Features

* **Tasks API:** Finished on the task dependency , where each task could have incoming and outgoing tasks, that would help us understand which task is dependent on which task. ([eee2f73](https://github.com/Jaal-Yantra-Textiles/v2/commit/eee2f7367b51e2f934a7b5a502fd3cf5b01d74e3))
* **Partners:** Workflow for partner creation with REST API ([8b76eb4](https://github.com/Jaal-Yantra-Textiles/v2/commit/8b76eb4c28c5023b117710893ef8a99f2797aebd))

# 1.0.0 (2025-01-25)


### Features

* implement full design system with UI components ([63923af](https://github.com/Jaal-Yantra-Textiles/v2/commit/63923af83a30dc5e791bd8aafe49152fcc63fe98))
