import rollupFiles from 'w-package-tools/src/rollupFiles.mjs'
import getFiles from 'w-package-tools/src/getFiles.mjs'


let fdSrc = './src'
let fdTar = './dist'


rollupFiles({
    fns: getFiles(fdSrc),
    fdSrc,
    fdTar,
    nameDistType: 'kebabCase',
    globals: {
        'fs': 'fs',
        'path': 'path',
        'crypto': 'crypto',
        'http': 'http',
        '@hapi/hapi': '@hapi/hapi',
        '@hapi/inert': '@hapi/inert',
    },
    external: [
        'fs',
        'path',
        'crypto',
        'http',
        '@hapi/hapi',
        '@hapi/inert',
    ],
})

