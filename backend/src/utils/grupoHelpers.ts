import { Types } from 'mongoose';
import { Grupo, IGrupo, gerarCodigoConvite } from '../models/Grupo';
import { Leitura } from '../models/Leitura';

export const gerarCodigoConviteUnico = async (): Promise<string> => {
  let codigo = gerarCodigoConvite();
  let existente = await Grupo.findOne({ codigoConvite: codigo });
  while (existente) {
    codigo = gerarCodigoConvite();
    existente = await Grupo.findOne({ codigoConvite: codigo });
  }
  return codigo;
};

export const removerUsuarioDoGrupo = async (
  grupo: IGrupo,
  usuarioId: string
): Promise<{ grupoExcluido: boolean; novoCriadorId?: string }> => {
  const usuarioObjectId = new Types.ObjectId(usuarioId);

  grupo.membros = grupo.membros.filter(
    (membroId) => membroId.toString() !== usuarioId
  );

  await Leitura.deleteMany({
    grupoId: grupo._id,
    usuarioId: usuarioObjectId,
  });

  if (grupo.criadorId.toString() === usuarioId) {
    if (grupo.membros.length === 0) {
      await Leitura.deleteMany({ grupoId: grupo._id });
      await Grupo.findByIdAndDelete(grupo._id);
      return { grupoExcluido: true };
    }

    grupo.criadorId = grupo.membros[0];
    await grupo.save();
    return {
      grupoExcluido: false,
      novoCriadorId: grupo.criadorId.toString(),
    };
  }

  await grupo.save();
  return { grupoExcluido: false };
};
