import config from 'app-config'
import autoprefixer from 'autoprefixer'

const scssConfig = config.isWidget
  ? '@use "scss/config/widget.scss" as *;'
  : '@use "scss/config/index.scss" as *;'

export default [
  {
    test: /\.scss$/,
    use: [
      'style-loader',
      {
        loader: 'css-loader',
        options: {
          sourceMap: true,
          modules: {
            mode: 'local',
            namedExport: false,
            exportLocalsConvention: 'as-is',
          },
        },
      },
      {
        loader: 'postcss-loader',
        options: {
          sourceMap: true,
          postcssOptions: {
            hideNothingWarning: true,
            plugins: () => [
              autoprefixer([
                'Android >= 4',
                'iOS >= 8',
                'Chrome >= 30',
                'Firefox >= 30',
                'Explorer >= 10',
                'Safari >= 8',
                'Opera >= 20',
              ]),
              require('postcss-import')
            ],
          }
        },
      },
      {
        loader: 'sass-loader',
        options: {
          sourceMap: true,
          additionalData: scssConfig,
          sassOptions: {
            loadPaths: [
              config.paths.base('node_modules'),
              config.paths.front('shared'),
              config.paths.front('client'),
            ]
          }
        },
      },
    ],
  },
]
