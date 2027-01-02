import request from 'superagent'

const responseCacheStorage = new Map<string, { expires: number, data: unknown }>()

function cacheKey({ method, endpoint, query }) {
  // A single endpoint serves different fiat currencies and token lists.
  return JSON.stringify([method, endpoint, query])
}

const createResponseHandler = (req, opts) => {
  const debug = `${opts.method.toUpperCase()} ${opts.endpoint}`

  const key = opts.cacheResponse ? cacheKey(opts) : undefined
  if (key) {
    const cached = responseCacheStorage.get(key)
    if (cached && cached.expires >= Date.now()) return Promise.resolve(cached.data)
    responseCacheStorage.delete(key)
  }

  // no cache - do request
  return new Promise((fulfill, reject) => req.end((err, res) => {
    let serverError

    if (opts.sourceError && err) {
      return reject(err)
    }

    // Errors
    if (!res && !err) {
      serverError = `Connection failed: ${debug}`
    }
    else if (!res || res.statusCode >= 500) {
      serverError = 'We`re having technical issues at that moment. Please try again later'
    }

    if (serverError) {
      return reject(new Error(`Connection failed: ${debug}, server error:${serverError}`))
    }

    if (err) {
      return reject({ resData: err, res })
    }

    let { body } = res

    if (!body) {
      try {
        body = JSON.parse(res.text)
      }
      catch (err) {
        return reject(err)
      }
    }

    try {
      const data = opts.modifyResult(body)
      if (key && (!opts.cacheWhen || opts.cacheWhen(data))) {
        const now = Date.now()
        for (const [entry, value] of responseCacheStorage) {
          if (value.expires < now) responseCacheStorage.delete(entry)
        }
        responseCacheStorage.set(key, { data, expires: now + opts.cacheResponse })
      }
      fulfill(data)
    } catch (error) {
      reject(error)
    }
  }))
}


const defaultOptions = {
  sameOrigin: false,
  modifyResult: (resData) => resData,
}

/**
 *
 * @param {Object} options
 * @param {String} options.endpoint
 * @param {String} options.method
 * @param {Object} options.headers
 * @param {Object} options.query
 * @param {Object} options.body
 * @param {number} options.delay
 */
const sendRequest = (options) => {
  const opts = { ...defaultOptions, ...options }
  const req = request[opts.method](opts.endpoint)

  if (opts.headers) {
    req.set({
      ...opts.headers,
    })
  }

  if (opts.timeout) {
    req.timeout({
      response: 5000,  // Wait 5 seconds for the server to start sending,
      deadline: 60000, // but allow 1 minute for the file to finish loading.
      ...opts.timeout,
    })
  }

  if (opts.query) {
    req.query(opts.query)
  }

  if (opts.body) {
    req.send(opts.body)
  }

  if (opts.sameOrigin) {
    req.withCredentials()
  }

  const responseHandler = createResponseHandler(req, opts)
  //@ts-ignore
  responseHandler.abort = req.abort.bind(req)

  return responseHandler
}

const requestByMethod = (method) => (endpoint, opts = {}) => sendRequest({ ...opts, endpoint, method })


export default {
  get: requestByMethod('get'),
  post: requestByMethod('post'),
  patch: requestByMethod('patch'),
  put: requestByMethod('put'),
  delete: requestByMethod('delete'),
}
