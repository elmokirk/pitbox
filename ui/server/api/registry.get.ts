import { localOnly, registry } from '../utils/pitbox'
export default defineEventHandler(async event => { localOnly(event); return registry(getQuery(event).refresh === '1') })
