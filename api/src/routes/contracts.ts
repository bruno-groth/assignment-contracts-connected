import type { FastifyInstance } from 'fastify';
import { ContractError } from '../contract/errors.ts';
import type { Storage } from '../storage/storage.ts';
import { createContract, type CreatedContract } from '../template/newContract.ts';
import { WORD_DOCUMENT } from './templates.ts';

const newContractSchema = {
  type: 'object',
  required: ['templateId', 'values'],
  properties: { templateId: { type: 'string' }, values: { type: 'object', additionalProperties: { type: ['string', 'null'] } } },
};

export function contractRoutes(app: FastifyInstance, storage: Storage): void {
  app.post<{ Body: { templateId: string; values: Record<string, string | null> } }>('/api/contracts', { schema: { body: newContractSchema } }, async (request, reply) => {
    const { templateId, values } = request.body;
    const contract = await createContract(await storage.readTemplateFile(templateId), await storage.readTemplate(templateId), values);
    const id = await storage.saveContract(contract);
    const { file: _file, ...details } = contract;
    return reply.code(201).send({ id, ...details });
  });

  app.get<{ Params: { id: string }; Querystring: { download?: string } }>('/api/contracts/:id/document', async (request, reply) => {
    const { id } = request.params;
    const file = await storage.readContractFile(id);
    if (request.query.download !== undefined) {
      const contract = await storage.readContractDetails(id);
      if (!contract.ready) {
        throw new ContractError('NOT_READY', `This contract is not ready to download. Still missing: ${contract.missing.map(({ label }) => label).join(', ')}.`, {
          fields: contract.missing.map(({ code }) => code),
        });
      }
      await storage.updateCompany({ projects: [projectOf(contract)], pastContracts: [] }, { isNewest: true });
      reply.header('Content-Disposition', attachment(fileNameOf(contract)));
    }
    return reply.type(WORD_DOCUMENT).send(file);
  });
}

type WithValues = Pick<CreatedContract, 'values'>;
const valueOf = ({ values }: WithValues, code: string) => values.find((value) => value.code === code)?.value ?? null;

const projectOf = (contract: WithValues) => ({
  name: valueOf(contract, 'project_name'),
  number: valueOf(contract, 'project_number'),
  address: valueOf(contract, 'project_location_address'),
  owner: valueOf(contract, 'project_owner_name'),
  highestSubcontractNumber: valueOf(contract, 'scope_contract_number'),
});

/** Subcontract NB-2026-047-SC-006 - Bayside Concrete Co.docx, without characters that Windows refuses in a file name. */
function fileNameOf(contract: WithValues): string {
  const number = valueOf(contract, 'scope_contract_number');
  const subcontractor = valueOf(contract, 'selling_company_name');
  const name = `Subcontract${number ? ` ${number}` : ''}${subcontractor ? ` - ${subcontractor}` : ''}`;
  // Without the full stop of "Co.", which would give "Co..docx".
  return `${name.replace(/[\\/:*?"<>|]/g, '-').replace(/[. ]+$/, '')}.docx`;
}

/** Headers only allow plain characters, so the full name is encoded, with a simple one for old browsers. */
function attachment(fileName: string): string {
  const simple = fileName.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^ -~]|%/g, '_');
  const encoded = encodeURIComponent(fileName).replace(/['()*]/g, (letter) => `%${letter.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${simple}"; filename*=UTF-8''${encoded}`;
}
