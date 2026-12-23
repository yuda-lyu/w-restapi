//routesToSwagger之對拍案例(皆不含特殊字元: 無單引號、反斜線、換行、樣板佔位字樣)
//golden-swagger.json為改前版本(以字串樣板加JSON5.parse產生)對這些案例之輸出, 逐鍵逐值且鍵序相同

let propsStore = {
    id: { type: 'string', description: 'id description' },
    prodName: { type: 'string', description: 'prodName description' },
    price: { type: 'number', description: 'price description' },
}

let propsPet = {
    id: { type: 'string', description: 'id description' },
    petName: { type: 'string', description: 'petName description' },
    petAge: { type: 'string', description: 'petAge description' },
}

let cases = [
    { name: 'noRoutes', args: ['localhost:8080', 'api', []] },
    { name: 'noRoutesDefaults', args: [] },
    { name: 'single', args: ['localhost:8080', 'api', [{ apiName: 'store', props: propsStore }]] },
    { name: 'multi', args: ['localhost:8080', 'api', [{ apiName: 'store', props: propsStore }, { apiName: 'pet', props: propsPet }], 'defToken'] },
    { name: 'emptyProps', args: ['localhost:8080', 'api', [{ apiName: 'tab', props: {} }]] },
    {
        name: 'types',
        args: ['localhost:8080', 'api', [{
            apiName: 'tab',
            props: {
                a: { type: 'string', description: 'type string' },
                b: { type: 'integer', description: 'type integer' },
                c: { type: 'number', description: 'type number' },
                d: { type: 'boolean', description: 'type boolean' },
                e: { type: 'array', description: 'type array' },
                f: { type: 'object', description: 'type object' },
                g: { type: 'file', description: 'type file' },
            },
        }]],
    },
    { name: 'tokenSet', args: ['localhost:8080', 'api', [{ apiName: 'store', props: propsStore }], 'abc-123_XYZ.456'] },
    { name: 'hostBase', args: ['example.com:9000', 'v1/api', [{ apiName: 'store', props: propsPet }], ''] },
    {
        name: 'textChars',
        args: ['localhost:8080', 'api', [{
            apiName: 'tab',
            props: {
                name: { type: 'string', description: '中文說明, "double quoted", <tag> & 100% $1 $& (range {a..b})' },
            },
        }], 'tk'],
    },
    {
        name: 'extraKeys',
        args: ['localhost:8080', 'api', [{
            apiName: 'tab',
            props: {
                id: { type: 'integer', description: 'id', format: 'int64', required: true, enum: [1, 2, 3], nested: { x: 1, y: [true, null, 'z'] } },
                name: { type: 'string', description: 'name', maxLength: 20, example: 'abc' },
            },
        }]],
    },
    {
        name: 'numericKeys',
        args: ['localhost:8080', 'api', [{
            apiName: 'tab',
            props: {
                b: { type: 'string', description: 'b' },
                2: { type: 'string', description: 'two' },
                1: { type: 'number', description: 'one' },
            },
        }]],
    },
    { name: 'dupApiName', args: ['localhost:8080', 'api', [{ apiName: 't', props: propsStore }, { apiName: 't', props: propsPet }]] },
    { name: 'routesAsObject', args: ['localhost:8080', 'api', { x: { apiName: 'store', props: propsStore }, y: { apiName: 'pet', props: propsPet } }] },
    {
        name: 'incompleteDropped',
        args: ['localhost:8080', 'api', [
            { apiName: 'noProps' },
            { apiName: 'noDesc', props: { id: { type: 'string' } } },
            { apiName: 'noType', props: { id: { description: 'x' } } },
            { apiName: 'mixed', props: { ok: { type: 'string', description: 'ok' }, noDesc: { type: 'string' } } },
            { apiName: 5, props: propsStore },
            { props: propsStore },
        ]],
    },
]


export { cases }
